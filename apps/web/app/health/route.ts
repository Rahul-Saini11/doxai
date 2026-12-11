export function GET() {
  return Response.json(
    { status: 'ok', service: 'doxai-web' },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
