import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ChatWorkspace } from '@/components/chat/workspace';
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <ChatWorkspace key={id} conversationId={id} />;
}
