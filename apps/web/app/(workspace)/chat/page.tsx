import { z } from 'zod';
import { ChatWorkspace } from '@/components/chat/workspace';
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ document?: string }>;
}) {
  const { document } = await searchParams;
  const initial = z.uuid().safeParse(document);
  return (
    <ChatWorkspace
      key={initial.success ? initial.data : 'new'}
      initialDocument={initial.success ? initial.data : undefined}
    />
  );
}
