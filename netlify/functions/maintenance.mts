/**
 * Scheduled housekeeping for the serverless deployment (every 5 minutes, UTC).
 * Calls the secret-protected maintenance endpoint, which expires stale holds,
 * expires unpaid appointments, sends in-app reminders and expires loyalty points.
 */
export default async () => {
  const site = process.env.URL || 'https://serein-studio.netlify.app';
  const secret = process.env.MAINTENANCE_SECRET;
  if (!secret) {
    return new Response(JSON.stringify({ skipped: 'MAINTENANCE_SECRET is not configured' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }
  const response = await fetch(`${site}/api/v1/internal/maintenance`, {
    method: 'POST',
    headers: { 'x-maintenance-secret': secret },
  });
  const body = await response.text();
  console.log(JSON.stringify({ event: 'scheduled.maintenance', status: response.status, body: body.slice(0, 1000) }));
  return new Response(JSON.stringify({ status: response.status, body }), {
    status: response.ok ? 200 : 500,
    headers: { 'content-type': 'application/json' },
  });
};

export const config = {
  schedule: '*/5 * * * *',
};
