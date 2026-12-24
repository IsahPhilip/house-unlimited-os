import {
  UserRound,
  ShieldCheck,
} from "lucide-react";

import {
  requireStaff,
} from "@/lib/auth-server";

import {
  formatRole,
} from "@/lib/navigation";

export default async function ProfilePage() {
  const staff = await requireStaff();

  return (
    <div className="max-w-4xl space-y-6">

      <section>

        <h1 className="text-2xl font-bold tracking-tight">
          My Profile
        </h1>

        <p className="mt-2 text-sm text-gray-500">
          Your staff account and system access.
        </p>

      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-6">

        <div className="flex items-center gap-3">

          <UserRound
            size={23}
            className="text-[#005555]"
          />

          <h2 className="font-semibold">
            Personal information
          </h2>

        </div>

        <dl className="mt-6 grid gap-6 sm:grid-cols-2">

          <div>

            <dt className="text-sm text-gray-500">
              Full name
            </dt>

            <dd className="mt-2 font-medium">
              {staff.name}
            </dd>

          </div>

          <div>

            <dt className="text-sm text-gray-500">
              Email address
            </dt>

            <dd className="mt-2 break-all text-sm font-medium">
              {staff.email}
            </dd>

          </div>

        </dl>

      </section>

      <section className="rounded-xl border border-gray-200 bg-white p-6">

        <div className="flex items-center gap-3">

          <ShieldCheck
            size={23}
            className="text-[#005555]"
          />

          <h2 className="font-semibold">
            Assigned roles
          </h2>

        </div>

        <div className="mt-6 flex flex-wrap gap-2">

          {staff.roles.map((role) => (

            <span
              key={role}
              className="rounded-full bg-[#005555]/10 px-4 py-2 text-sm font-medium text-[#005555]"
            >
              {formatRole(role)}
            </span>

          ))}

        </div>

        <p className="mt-5 text-sm text-gray-500">
          Your roles and permissions are managed
          by the system administrator.
        </p>

      </section>

    </div>
  );
}