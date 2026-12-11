"use client";

import { useActionState } from "react";
import { btnPrimary, btnSecondary, inputCls, labelCls } from "@/components/admin/ui";
import FormSelect from "@/components/ui/FormSelect";
import { createKeyAction, type CreateState } from "./actions";

export default function CreateKeyForm({ orgs }: { orgs: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<CreateState, FormData>(createKeyAction, {});
  return (
    <section className="mb-6 rounded-3xl bg-white p-6">
      <h2 className="text-[16px] font-semibold text-ink">Ny nyckel</h2>
      <p className="mt-1 text-[14px] text-gray-500">
        Nyckeln når alla företag i katalogen som får ringas (AB, HB och KB utan reklamspärr). Spärrar och samtalsutfall sparas på bolaget du väljer.
      </p>
      <form action={action} className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <div>
          <span className={labelCls}>Bolag</span>
          <FormSelect name="org_id" ariaLabel="Bolag" defaultValue={orgs[0]?.id ?? ""} options={orgs.map((o) => ({ value: o.id, label: o.name }))} className="mt-1" />
        </div>
        <label className={labelCls}>
          Namn (syns i samtalsloggen)
          <input name="name" required maxLength={60} placeholder="Ringello" className={`mt-1 ${inputCls}`} />
        </label>
        <button type="submit" disabled={pending || orgs.length === 0} className={btnPrimary}>{pending ? "Skapar…" : "Skapa nyckel"}</button>
      </form>
      {state.error && <p role="alert" className="mt-3 text-[13px] text-rose-700">{state.error}</p>}
      {state.key && (
        <div role="status" className="mt-4 rounded-2xl bg-emerald-50 px-5 py-4 text-emerald-900">
          <p className="text-[13px] font-semibold">Kopiera nyckeln för {state.name} nu. Den visas inte igen.</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <code className="break-all text-[13px]">{state.key}</code>
            <button type="button" className={btnSecondary} onClick={() => navigator.clipboard.writeText(state.key!)}>Kopiera</button>
          </div>
        </div>
      )}
    </section>
  );
}
