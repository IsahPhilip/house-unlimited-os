import { redirect } from "next/navigation";
import Image from "next/image";

import LoginForm from "@/components/auth/login-form";
import { getCurrentStaff } from "@/lib/auth-server";

export default async function LoginPage() {
  const staff = await getCurrentStaff();

  if (staff) {
    redirect("/dashboard");
  }

  return (
    <main className="grid min-h-screen bg-white text-[#172E2D] lg:grid-cols-[1fr_1fr]">

      {/* Brand panel */}

      <section className="relative hidden flex-col justify-between overflow-hidden bg-[#005555] p-12 text-white lg:flex xl:p-16">

        <div className="flex items-center gap-3">
          <Image
            src="/house-unlimited-logo.png"
            alt="House Unlimited Nigeria"
            width={320}
            height={99}
            priority
            className="h-auto w-72 xl:w-80"
          />
        </div>

        <div className="relative z-10 max-w-md">

          <div className="mb-8 h-1 w-14 bg-[#D2B48C]" />

          <h1 className="text-5xl font-semibold leading-tight xl:text-6xl">
            Real Estate OS
          </h1>

          <p className="mt-6 text-lg leading-relaxed text-white/75">
            Your central workspace for managing
            leads, properties, transactions and
            operations.
          </p>
        </div>

        <p className="text-sm text-white/65">
          &copy; {new Date().getFullYear()} House Unlimited Nigeria
        </p>

      </section>

      {/* Login panel */}

      <section className="flex min-h-screen items-center justify-center px-6 py-12">

        <div className="w-full max-w-[400px]">

          <div className="mb-10 flex items-center gap-3 text-[#005555] lg:hidden">
            <Image
              src="/site-icon.png"
              alt=""
              width={46}
              height={40}
              className="h-10 w-auto"
            />

            <div>
              <p className="font-bold">
                HOUSE UNLIMITED
              </p>

              <p className="text-xs tracking-widest">
                NIGERIA
              </p>
            </div>
          </div>

          <div className="mb-8 space-y-3">

            <h2 className="text-3xl font-bold tracking-tight">
              Welcome back.
            </h2>

            <p className="text-sm leading-relaxed text-gray-500">
              Sign in to your staff account.
            </p>

          </div>

          <LoginForm />

        </div>
      </section>
    </main>
  );
}