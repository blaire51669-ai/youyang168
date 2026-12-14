// 本地自测：不连支付宝/微信，只验证签名与验签逻辑自洽。
// 用法: node scripts/selftest-sign.mjs
import { generateKeyPairSync } from 'node:crypto';
import { buildPagePayForm, verifyNotify } from '../functions/api/_lib/alipay.js';
import { rsaSign } from '../functions/api/_lib/pem.js';
import { importPrivateKey } from '../functions/api/_lib/pem.js';

const mk = () => generateKeyPairSync('rsa', { modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const merchant = mk(), alipayPlatform = mk();
const env = { ALIPAY_APP_ID: 'test', ALIPAY_PRIVATE_KEY: merchant.privateKey, ALIPAY_PUBLIC_KEY: alipayPlatform.publicKey,
  ALIPAY_NOTIFY_URL: 'https://www.youyang168.com/api/alipay-notify', ALIPAY_RETURN_URL: 'https://www.youyang168.com/order.html' };

let fail = 0;
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) fail++; };

const html = await buildPagePayForm(env, { outTradeNo: 'YH1', subject: '测试', totalYuan: 198 });
ok(html.includes('name="sign"') && html.includes('alipay.trade.page.pay'), '支付宝下单表单含签名');
const wap = await buildPagePayForm(env, { outTradeNo: 'YH1', subject: '测试', totalYuan: 198, mobile: true });
ok(wap.includes('alipay.trade.wap.pay'), '手机端走 wap.pay');

// 模拟支付宝回调：用"支付宝平台私钥"签名，业务端用对应公钥验签
const notify = { app_id: 'test', out_trade_no: 'YH1', trade_no: 'T1', total_amount: '198.00', trade_status: 'TRADE_SUCCESS', sign_type: 'RSA2' };
const str = Object.keys(notify).filter(k => k !== 'sign_type').sort().map(k => `${k}=${notify[k]}`).join('&');
notify.sign = await rsaSign(await importPrivateKey(alipayPlatform.privateKey), str);
ok(await verifyNotify(env, { ...notify }), '合法回调验签通过');
ok(!(await verifyNotify(env, { ...notify, total_amount: '0.01' })), '篡改金额被拒绝');
ok(!(await verifyNotify(env, { ...notify, out_trade_no: 'YH2' })), '篡改订单号被拒绝');
process.exit(fail ? 1 : 0);
