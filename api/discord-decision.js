import { equal } from '../server/shared.js';
import { decide } from '../server/notifications.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ status: 'error', message: 'Use POST' });
  const token = process.env.BOT_API_TOKEN?.trim();
  const supplied = req.headers.authorization?.replace(/^Bearer\s+/i, '').trim();
  if (!token || !supplied || !equal(supplied, token)) return res.status(401).json({ status: 'error', message: 'Unauthorized' });
  const { bookingId, decision } = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  if (!/^BK-\d{6}$/.test(bookingId) || !['approve', 'reject'].includes(decision)) return res.status(400).json({ status: 'error', message: 'Invalid decision' });
  const result = await decide(bookingId, decision);
  return res.status(result.status === 'success' ? 200 : 400).json({ status: result.status, changed: result.changed, message: result.changed ? 'ดำเนินการสำเร็จ' : 'รายการนี้ถูกดำเนินการแล้ว' });
}
