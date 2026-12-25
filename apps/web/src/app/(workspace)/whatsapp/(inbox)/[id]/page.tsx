import { notFound } from "next/navigation";

import InboxThread from "@/components/whatsapp/inbox-thread";

export default async function WhatsAppConversationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  )
    notFound();
  return <InboxThread key={id} id={id} />;
}
