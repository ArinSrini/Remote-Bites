/** What the lock screen shows for an order in progress. */
export interface LiveOrderState {
  code: string;
  outlet: string;
  /** Short status, e.g. "Preparing". */
  status: string;
  /** 0 placed .. 4 ready, 5 collected. */
  step: number;
  /** "1:10" style clock for when it will be ready. */
  readyAt: string;
  /** "1:04" style clock for when to leave. */
  leaveAt: string;
}

export interface LiveOrderSurface {
  /** Start (or update, if one is running) the lock-screen view for an order. */
  show(orderId: string, state: LiveOrderState): Promise<void>;
  end(orderId: string, final: LiveOrderState): Promise<void>;
}
