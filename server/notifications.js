import * as payloads from './message-payloads.js';
import {
  createGatewayActionRequest,
  createGatewayBookingRequest,
  createGatewayReturnRequest,
} from './line-gateway.js';
import { env, signAction, storage } from './shared.js';

export async function send(entries) {
  return Promise.all(entries.map(async ([target, create]) => {
    try {
      const request = create();
      if (target === 'discord' && envOptional('DISCORD_BOT_URL')) {
        try {
          const health = await fetch(`${envOptional('DISCORD_BOT_URL').replace(/\/$/, '')}/health`, { signal: AbortSignal.timeout(2500) });
          if (health.ok) {
            const botResponse = await fetch(`${envOptional('DISCORD_BOT_URL').replace(/\/$/, '')}/send`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${env('DISCORD_BOT_API_TOKEN')}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ payload: JSON.parse(request.payload) }),
              signal: AbortSignal.timeout(8000),
            });
            if (botResponse.ok) return { target, success: true, channel: 'bot', statusCode: botResponse.status };
            console.error('discord_bot_rejected', { statusCode: botResponse.status, body: await botResponse.text() });
          }
        } catch (error) {
          console.warn('discord_bot_unavailable', { message: error.message });
        }
      }
      const response = await fetch(request.url, {
        method: 'POST', headers: { ...request.headers, 'Content-Type': 'application/json' },
        body: request.payload, signal: AbortSignal.timeout(10000),
      });
      console.log('notification_result', { target, statusCode: response.status, requestId: response.headers.get('x-line-request-id') });
      if (!response.ok) console.error('notification_rejected', { target, body: await response.text() });
      return { target, success: response.ok, statusCode: response.status };
    } catch (error) {
      console.error('notification_error', { target, message: error.message });
      return { target, success: false };
    }
  }));
}

function envOptional(name) {
  return process.env[name]?.trim() || '';
}

export async function bookingNotifications(data) {
  const url = action => `${env('APP_URL').replace(/\/$/, '')}/api/approval?id=${encodeURIComponent(data.bookingId)}&action=${action}&signature=${signAction(data.bookingId, action)}`;
  return send([
    ['line_admin', () => payloads.createLineBookingRequest(data)],
    ['line_gateway', () => createGatewayBookingRequest(data)],
    ['discord', () => payloads.createDiscordBookingRequest(data, url('approve'), url('reject'))],
  ]);
}

export async function returnNotifications(data) {
  return send([
    ['line_gateway', () => createGatewayReturnRequest(data)],
    ['service_en_alert', () => createGatewayReturnRequest(data, 'service_en_alert')],
    ['discord', () => payloads.createDiscordReturnRequest(data)],
  ]);
}

export async function decide(bookingId, decision, replyToken) {
  const result = await storage({ action: 'booking_action', bookingId, decision });
  if (result.status === 'success' && result.changed) {
    const { driverName, purpose, statusText } = result.notificationData;
    const notifications = [
      ['discord', () => payloads.createDiscordActionRequest(bookingId, driverName, purpose, statusText)],
    ];
    if (replyToken) {
      notifications.push([
        'line_admin',
        () => payloads.createLineReplyRequest(replyToken, bookingId, driverName, purpose, statusText),
      ]);
    } else {
      notifications.push([
        'service_en_alert',
        () => createGatewayActionRequest(bookingId, driverName, purpose, statusText, 'service_en_alert'),
      ]);
    }
    if (decision !== 'approve') {
      notifications.push(['line_gateway', () => createGatewayActionRequest(bookingId, driverName, purpose, statusText)]);
    }
    result.notifications = await send(notifications);
  }
  return result;
}
