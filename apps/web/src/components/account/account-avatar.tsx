import Image from "next/image";
import { accountInitials, avatarUrl } from "@/lib/account";

export function AccountAvatar({
  name,
  version,
  size,
  className = "",
}: {
  name: string;
  version?: string | null;
  size: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-[#cde5dc] font-semibold text-[#005555] ${className}`}
      style={{ width: size, height: size }}
    >
      {version ? (
        <Image
          alt=""
          src={avatarUrl(version)}
          width={size}
          height={size}
          unoptimized
          className="size-full object-cover"
        />
      ) : (
        accountInitials(name)
      )}
    </span>
  );
}
