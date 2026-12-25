import { MessagesSquare } from "lucide-react";

export default function WhatsAppInboxPage() {
  return (
    <div className="grid h-full min-h-72 place-items-center bg-[#f6f8f8] p-6">
      <div className="text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-xl bg-[#e1eeee] text-[#005555]">
          <MessagesSquare size={23} aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-base font-semibold">Select a conversation</h1>
        <p className="mt-1 text-sm text-gray-600">
          Message history and CRM details will open here.
        </p>
      </div>
    </div>
  );
}
