"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { useSetup } from "../../SetupProvider";
import { StepHeading } from "../StepHeading";
import s from "../setup.module.css";

/** "Ready to go — setup complete". Marks setup finished on arrival. */
export function ReadyStep() {
  const router = useRouter();
  const { setup, finish } = useSetup();
  const b = setup.business;
  const name = b.display_name || b.name;
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<"customer" | "dashboard" | null>(null);
  const marked = useRef(false);

  useEffect(() => {
    if (marked.current || setup.status === "completed") return;
    marked.current = true;
    finish("completed").catch(() => setError("We couldn’t save your progress. You can still continue."));
  }, [finish, setup.status]);

  function go(target: "customer" | "dashboard") {
    setLeaving(target);
    // Order creation isn't built yet; both routes land on the workspace for now.
    router.push("/workspace");
  }

  const rows: Array<[string, string]> = [
    ["Business", [name, b.category].filter(Boolean).join(" · ")],
    ["Brand", [b.logo ? "Logo added" : "No logo yet", b.brand_color ?? "Default colour"].join(" · ")],
    ["Preferences", [b.currency, b.time_zone, b.date_format].join(" · ")],
  ];

  return (
    <div className={s.stack}>
      <div className={s.badge}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/tick-circle-lg.svg" alt="" width={32} height={32} />
      </div>
      <StepHeading>You’re ready to go</StepHeading>
      <div className={s.fields}>
        <p className={s.lead}>
          {name} is set up. Next, add your first customer and create their order — your customer gets a private portal to follow along.
        </p>
        {error && <Alert title="Something went wrong">{error}</Alert>}
        <dl className={s.summary}>
          {rows.map(([label, value]) => (
            <div key={label} className={s.summaryRow}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className={s.actions}>
        <Button type="button" onClick={() => go("customer")} loading={leaving === "customer"}>
          Add first customer
        </Button>
        <Button type="button" variant="ghost" onClick={() => go("dashboard")} disabled={!!leaving}>
          Go to dashboard
        </Button>
      </div>
    </div>
  );
}
