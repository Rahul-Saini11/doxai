import { AuthForm } from '@/components/auth/auth-form';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ logout?: string }>;
}) {
  const params = await searchParams;
  return (
    <AuthForm
      providerWarning={params.logout === 'provider-unavailable'}
      serverWarning={params.logout === 'server-unavailable'}
    />
  );
}
