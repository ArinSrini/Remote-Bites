import { formatINR } from '@remote-bites/contracts';

interface PageArgs {
  orderId: string;
  code: string;
  outletName: string;
  amountPaise: number;
  token: string;
  provider: 'mock' | 'razorpay';
  keyId: string | null;
  providerOrderId: string;
  email: string;
  name: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * The page the app opens in a web view to take payment. With Razorpay keys it
 * hands off to Razorpay Checkout (UPI, cards, wallets); without, it shows a mock
 * UPI sheet that drives the same signed-webhook path. Either way it reports the
 * result to the app with postMessage.
 */
export function checkoutPage(a: PageArgs): string {
  const amount = formatINR(a.amountPaise);
  const data = JSON.stringify({
    orderId: a.orderId,
    token: a.token,
    provider: a.provider,
    keyId: a.keyId,
    providerOrderId: a.providerOrderId,
    amount: a.amountPaise,
    email: a.email,
    name: a.name,
    code: a.code,
  }).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<title>Pay ${esc(amount)} · Remote Bites</title>
<style>
  :root{color-scheme:dark}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;background:#0A0B10;color:#F2F4FA;font:16px/1.4 -apple-system,system-ui,sans-serif;display:flex;flex-direction:column;justify-content:flex-end}
  .sheet{padding:28px 22px 34px;border-radius:28px 28px 0 0;background:#14161F;border-top:1px solid rgba(255,255,255,.08)}
  .label{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#9097AD;font-weight:700}
  .amount{font-size:44px;font-weight:800;color:#FFC20E;margin:6px 0 2px;letter-spacing:-.02em}
  .muted{color:#9097AD;font-size:14px}
  .apps{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:22px 0}
  .app{height:64px;border-radius:16px;border:1px solid rgba(255,255,255,.1);background:#1B1E2A;color:#F2F4FA;font:600 13px inherit;display:flex;align-items:center;justify-content:center;cursor:pointer}
  .app[aria-pressed=true]{border-color:#FFC20E;background:#2A2410}
  button.pay{width:100%;height:58px;border:0;border-radius:29px;background:#FFC20E;color:#0A0B10;font:800 17px inherit;cursor:pointer}
  button.pay:disabled{opacity:.6}
  button.link{background:none;border:0;color:#9097AD;font:600 14px inherit;margin-top:14px;width:100%;cursor:pointer}
  .note{margin-top:14px;font-size:12px;color:#5C6275;text-align:center}
  .err{color:#FF8A7A;font-size:14px;min-height:20px;margin-top:10px;text-align:center}
</style></head>
<body>
<div class="sheet">
  <div class="label">${esc(a.outletName)} · ${esc(a.code)}</div>
  <div class="amount">${esc(amount)}</div>
  <div class="muted">${a.provider === 'mock' ? 'Test payment. No money moves.' : 'Secured by Razorpay'}</div>
  ${
    a.provider === 'mock'
      ? `<div class="apps" role="radiogroup" aria-label="UPI app">
           <button class="app" aria-pressed="true">GPay</button>
           <button class="app" aria-pressed="false">PhonePe</button>
           <button class="app" aria-pressed="false">Paytm</button>
         </div>`
      : '<div style="height:22px"></div>'
  }
  <button class="pay" id="pay">Pay ${esc(amount)}</button>
  <button class="link" id="cancel">Back to cart</button>
  <div class="err" id="err" role="alert"></div>
  ${a.provider === 'mock' ? '<div class="note">Mock gateway · webhook is signed and verified like the real one</div>' : ''}
</div>
${a.provider === 'razorpay' ? '<script src="https://checkout.razorpay.com/v1/checkout.js"></script>' : ''}
<script>
const D = ${data};
function send(msg){
  const s = JSON.stringify(Object.assign({ source: 'rb-payment', orderId: D.orderId }, msg));
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(s);
  if (window.parent && window.parent !== window) window.parent.postMessage(s, '*');
}
const err = document.getElementById('err');
const pay = document.getElementById('pay');
document.querySelectorAll('.app').forEach(b => b.onclick = () => {
  document.querySelectorAll('.app').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
});
document.getElementById('cancel').onclick = () => send({ status: 'cancelled' });
async function post(path, body){
  const r = await fetch(path + '?t=' + encodeURIComponent(D.token), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || 'Payment failed');
  return j;
}
pay.onclick = async () => {
  err.textContent = ''; pay.disabled = true; pay.textContent = 'Processing…';
  try {
    if (D.provider === 'mock') {
      await post('/payments/mock/' + D.orderId + '/capture');
      send({ status: 'success' });
    } else {
      const rzp = new Razorpay({
        key: D.keyId, order_id: D.providerOrderId, amount: D.amount, currency: 'INR',
        name: 'Remote Bites', description: D.code, prefill: { email: D.email, name: D.name },
        theme: { color: '#FFC20E' },
        handler: async (res) => {
          try { await post('/payments/razorpay/verify', res); send({ status: 'success' }); }
          catch (e) { err.textContent = e.message; pay.disabled = false; pay.textContent = 'Try again'; }
        },
        modal: { ondismiss: () => { pay.disabled = false; pay.textContent = 'Pay again'; } },
      });
      rzp.on('payment.failed', (r) => { err.textContent = r.error.description; send({ status: 'failed', reason: r.error.description }); });
      rzp.open();
    }
  } catch (e) {
    err.textContent = e.message; pay.disabled = false; pay.textContent = 'Try again';
    send({ status: 'failed', reason: e.message });
  }
};
</script>
</body></html>`;
}
