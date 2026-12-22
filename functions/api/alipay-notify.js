import * as alipay from './_lib/alipay.js';

// 失败时在 Cloudflare 日志里打印原因（不打印密钥和签名），方便排查
function fail(reason, extra = {}) {
  console.log('[alipay-notify] FAIL: ' + reason, JSON.stringify(extra));
  return respond('failure');
}

function respond(text) {
  return new Response(text, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

export async function onRequestPost({ request, env }) {
  const bodyText = await request.text();
  const params = Object.fromEntries(new URLSearchParams(bodyText));

  if (params.app_id !== env.ALIPAY_APP_ID) return fail('app_id 与 ALIPAY_APP_ID 不一致', { got: params.app_id, want: env.ALIPAY_APP_ID, out_trade_no: params.out_trade_no });

  let valid;
  try {
    valid = await alipay.verifyNotify(env, params);
  } catch (e) {
    return fail('验签异常（多半是 ALIPAY_PUBLIC_KEY 格式不对）: ' + e.message, { out_trade_no: params.out_trade_no });
  }
  if (!valid) return fail('验签失败（检查 ALIPAY_PUBLIC_KEY 是否为支付宝公钥而不是应用公钥，是否正式环境的）', { out_trade_no: params.out_trade_no });

  const { out_trade_no, trade_status, trade_no, total_amount } = params;
  if (!out_trade_no) return fail('缺少 out_trade_no');

  const order = await env.DB.prepare(`SELECT * FROM orders WHERE id = ?`).bind(out_trade_no).first();
  if (!order) return fail('订单不存在', { out_trade_no });

  // 金额校验（支付宝金额单位是元，订单金额存的是分）
  const orderYuan = (order.total_cents / 100).toFixed(2);
  if (total_amount !== orderYuan) return fail('金额不一致', { out_trade_no, total_amount, orderYuan });

  if (trade_status !== 'TRADE_SUCCESS' && trade_status !== 'TRADE_FINISHED') {
    return respond('success'); // 其他状态：确认收到，不处理业务
  }

  console.log('[alipay-notify] OK verified', JSON.stringify({ out_trade_no, trade_status, order_status: order.status }));

  // 幂等
  const dup = await env.DB.prepare(`SELECT id FROM payment_notifications WHERE id = ?`).bind(trade_no).first();
  if (dup) return respond('success');

  // 待付款订单正常入账；已被取消的订单如果顾客实际付了款，也要入账（否则钱收了订单却是作废状态），
  // 由后台人工决定发货或退款。
  if (order.status === 'pending_payment' || order.status === 'cancelled') {
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE orders SET status = 'paid', payment_method = 'alipay', payment_trade_no = ?, paid_at = datetime('now') WHERE id = ?`
      ).bind(trade_no, out_trade_no),
      env.DB.prepare(
        `INSERT INTO payment_notifications (id, order_id, provider) VALUES (?, ?, 'alipay')`
      ).bind(trade_no, out_trade_no),
    ]);
  }

  return respond('success');
}
