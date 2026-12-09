/**
 * Atomic Redis scripts behind the stock semaphore.
 *
 * Every function runs as one Lua script, so Redis executes it without
 * interleaving. Two diners tapping "add" on the last samosa in the same
 * millisecond are serialised here: exactly one gets it.
 *
 * Keys
 *   stk:{item}        hash  total | sold | held          free = total - sold - held
 *   hold:{hold}       hash  itemId outletId userId qty optionIds unitPrice state createdAt expAt stockless
 *   holds:exp         zset  holdId -> expiry (ms); the reaper drains it
 *   cart:{user}       set   the user's live hold ids (the cart *is* the holds)
 *   committed:{hold}  str   marker that makes commit idempotent
 *   slot:{outlet}:{t} hash  cap | used                     kitchen capacity per 10-minute slot
 *   wl:{item} / wlset:{item}  FIFO waitlist + dedupe set
 *
 * These scripts touch keys derived from hold data (stk:<itemId>), which is fine
 * on a single Redis primary. Sharding would mean hash-tagging by outlet.
 */

export const LUA = {
  acquire: {
    numberOfKeys: 4,
    // KEYS: stk, hold, holds:exp, cart
    // ARGV: holdId qty expAt now stockless itemId outletId userId optionIds unitPrice
    lua: `
local qty = tonumber(ARGV[2])
local stockless = ARGV[5] == '1'
local free = -1
if not stockless then
  local v = redis.call('HMGET', KEYS[1], 'total', 'sold', 'held')
  if not v[1] then return {-2, 0} end
  free = tonumber(v[1]) - tonumber(v[2] or '0') - tonumber(v[3] or '0')
  if free < qty then return {-1, free} end
  redis.call('HINCRBY', KEYS[1], 'held', qty)
  free = free - qty
end
redis.call('HSET', KEYS[2], 'itemId', ARGV[6], 'outletId', ARGV[7], 'userId', ARGV[8], 'qty', qty,
  'optionIds', ARGV[9], 'unitPrice', ARGV[10], 'state', 'cart', 'createdAt', ARGV[4], 'expAt', ARGV[3],
  'stockless', ARGV[5])
redis.call('PEXPIREAT', KEYS[2], tonumber(ARGV[3]) + 3600000)
redis.call('ZADD', KEYS[3], ARGV[3], ARGV[1])
redis.call('SADD', KEYS[4], ARGV[1])
return {1, free}
`,
  },

  release: {
    numberOfKeys: 2,
    // KEYS: hold, holds:exp   ARGV: holdId qty(0 = all) allowPaying
    lua: `
local h = redis.call('HMGET', KEYS[1], 'itemId', 'qty', 'userId', 'state', 'stockless')
if not h[1] then return {0, ''} end
if h[4] == 'paying' and ARGV[3] ~= '1' then return {-3, h[1]} end
local have = tonumber(h[2])
local q = tonumber(ARGV[2])
if q <= 0 or q > have then q = have end
if h[5] ~= '1' then
  local stk = 'stk:' .. h[1]
  local held = redis.call('HINCRBY', stk, 'held', -q)
  if held < 0 then redis.call('HSET', stk, 'held', 0) end
end
if q == have then
  redis.call('DEL', KEYS[1])
  redis.call('ZREM', KEYS[2], ARGV[1])
  redis.call('SREM', 'cart:' .. h[3], ARGV[1])
else
  redis.call('HINCRBY', KEYS[1], 'qty', -q)
end
return {q, h[1]}
`,
  },

  touch: {
    numberOfKeys: 1,
    // KEYS: holds:exp   ARGV: now holdMs capMs holdId...
    // Renews cart holds while the diner is active, never past createdAt + cap.
    lua: `
local now = tonumber(ARGV[1])
local holdMs = tonumber(ARGV[2])
local cap = tonumber(ARGV[3])
local earliest = 0
for i = 4, #ARGV do
  local key = 'hold:' .. ARGV[i]
  local h = redis.call('HMGET', key, 'state', 'createdAt', 'expAt')
  if h[1] == 'cart' then
    local target = math.min(now + holdMs, tonumber(h[2]) + cap)
    local exp = tonumber(h[3])
    if target > exp then
      exp = target
      redis.call('HSET', key, 'expAt', exp)
      redis.call('PEXPIREAT', key, exp + 3600000)
      redis.call('ZADD', KEYS[1], exp, ARGV[i])
    end
    if earliest == 0 or exp < earliest then earliest = exp end
  end
end
return earliest
`,
  },

  freeze: {
    numberOfKeys: 1,
    // KEYS: holds:exp   ARGV: expAt holdId...
    // Checkout: all holds must still exist, then all move to the payment window together.
    lua: `
for i = 2, #ARGV do
  if redis.call('EXISTS', 'hold:' .. ARGV[i]) == 0 then return {-1, ARGV[i]} end
end
for i = 2, #ARGV do
  local key = 'hold:' .. ARGV[i]
  redis.call('HSET', key, 'state', 'paying', 'expAt', ARGV[1])
  redis.call('PEXPIREAT', key, tonumber(ARGV[1]) + 3600000)
  redis.call('ZADD', KEYS[1], ARGV[1], ARGV[i])
end
return {1, ''}
`,
  },

  thaw: {
    numberOfKeys: 1,
    // KEYS: holds:exp   ARGV: expAt holdId...   Payment abandoned: holds go back to the cart.
    lua: `
for i = 2, #ARGV do
  local key = 'hold:' .. ARGV[i]
  if redis.call('HGET', key, 'state') == 'paying' then
    redis.call('HSET', key, 'state', 'cart', 'expAt', ARGV[1])
    redis.call('PEXPIREAT', key, tonumber(ARGV[1]) + 3600000)
    redis.call('ZADD', KEYS[1], ARGV[1], ARGV[i])
  end
end
return 1
`,
  },

  commit: {
    numberOfKeys: 3,
    // KEYS: hold, holds:exp, committed   ARGV: holdId itemId qty stockless userId
    // Returns 1 committed from hold, 2 re-acquired after the hold expired,
    //         3 already committed (idempotent replay), -1 sold out meanwhile.
    lua: `
if redis.call('EXISTS', KEYS[3]) == 1 then return 3 end
local stk = 'stk:' .. ARGV[2]
local h = redis.call('HMGET', KEYS[1], 'qty')
if h[1] then
  local q = tonumber(h[1])
  if ARGV[4] ~= '1' then
    local held = redis.call('HINCRBY', stk, 'held', -q)
    if held < 0 then redis.call('HSET', stk, 'held', 0) end
    redis.call('HINCRBY', stk, 'sold', q)
  end
  redis.call('DEL', KEYS[1])
  redis.call('ZREM', KEYS[2], ARGV[1])
  redis.call('SREM', 'cart:' .. ARGV[5], ARGV[1])
  redis.call('SET', KEYS[3], '1', 'EX', 172800)
  return 1
end
if ARGV[4] == '1' then
  redis.call('SET', KEYS[3], '1', 'EX', 172800)
  return 2
end
local q = tonumber(ARGV[3])
local v = redis.call('HMGET', stk, 'total', 'sold', 'held')
if not v[1] then return -1 end
local free = tonumber(v[1]) - tonumber(v[2] or '0') - tonumber(v[3] or '0')
if free < q then return -1 end
redis.call('HINCRBY', stk, 'sold', q)
redis.call('SET', KEYS[3], '1', 'EX', 172800)
return 2
`,
  },

  uncommit: {
    numberOfKeys: 1,
    // KEYS: stk   ARGV: qty    Gives stock back after a refund.
    lua: `
local sold = redis.call('HINCRBY', KEYS[1], 'sold', -tonumber(ARGV[1]))
if sold < 0 then redis.call('HSET', KEYS[1], 'sold', 0) end
return 1
`,
  },

  reap: {
    numberOfKeys: 1,
    // KEYS: holds:exp   ARGV: now limit     Releases expired holds; returns touched item ids.
    lua: `
local ids = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, tonumber(ARGV[2]))
local touched = {}
for _, id in ipairs(ids) do
  local key = 'hold:' .. id
  local h = redis.call('HMGET', key, 'itemId', 'qty', 'userId', 'stockless')
  if h[1] then
    if h[4] ~= '1' then
      local stk = 'stk:' .. h[1]
      local held = redis.call('HINCRBY', stk, 'held', -tonumber(h[2]))
      if held < 0 then redis.call('HSET', stk, 'held', 0) end
      table.insert(touched, h[1])
    end
    redis.call('DEL', key)
    redis.call('SREM', 'cart:' .. h[3], id)
  end
  redis.call('ZREM', KEYS[1], id)
end
return touched
`,
  },

  setFree: {
    numberOfKeys: 1,
    // KEYS: stk   ARGV: free    "There are N available right now" -> total = sold + held + N
    lua: `
local v = redis.call('HMGET', KEYS[1], 'sold', 'held')
local total = tonumber(v[1] or '0') + tonumber(v[2] or '0') + tonumber(ARGV[1])
redis.call('HSET', KEYS[1], 'total', total)
if not v[1] then redis.call('HSET', KEYS[1], 'sold', 0, 'held', 0) end
return total
`,
  },

  acquireSlot: {
    numberOfKeys: 1,
    // KEYS: slot   ARGV: cap units ttlSeconds
    lua: `
local used = tonumber(redis.call('HGET', KEYS[1], 'used') or '0')
local cap = tonumber(ARGV[1])
local units = tonumber(ARGV[2])
if used + units > cap then return {-1, used} end
redis.call('HSET', KEYS[1], 'cap', cap)
used = redis.call('HINCRBY', KEYS[1], 'used', units)
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3]))
return {1, used}
`,
  },

  releaseSlot: {
    numberOfKeys: 1,
    lua: `
local used = redis.call('HINCRBY', KEYS[1], 'used', -tonumber(ARGV[1]))
if used < 0 then redis.call('HSET', KEYS[1], 'used', 0) used = 0 end
return used
`,
  },
} as const;

export type ScriptName = keyof typeof LUA;
