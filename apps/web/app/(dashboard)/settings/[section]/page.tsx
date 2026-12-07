"use client";
import { notFound, useParams } from "next/navigation";
import type { SectionKey } from "@/lib/settings";
import { Account } from "../sections/Account";
import { Business } from "../sections/Business";
import { Notifications } from "../sections/Notifications";
import { Portal } from "../sections/Portal";
import { Preferences } from "../sections/Preferences";
import { Security } from "../sections/Security";

const VIEWS: Record<SectionKey, () => React.JSX.Element> = { account: Account, business: Business, preferences: Preferences, notifications: Notifications, portal: Portal, security: Security };

export default function Page() {
  const { section } = useParams<{ section: string }>();
  const View = VIEWS[section as SectionKey];
  if (!View) notFound();
  return <View />;
}
