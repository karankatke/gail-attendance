import { useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { isConfigured } from "./lib/env";
import { installBackGuard, useBackLayer } from "./lib/back";
import { Layout, OWNER_TABS, SUPERVISOR_TABS } from "./components/Layout";
import { LoginScreen } from "./components/LoginScreen";
import { SetupScreen } from "./components/SetupScreen";
import { Spinner } from "./components/ui";
import { HomePage } from "./pages/Home";
import { ReportsPage } from "./pages/Reports";
import { MorePage } from "./pages/Settings";
import { SupervisorAttendancePage } from "./pages/SupervisorAttendance";
import { BataPage } from "./pages/Bata";
import { MeterDetailsPage } from "./pages/MeterDetails";
import { MetersPage } from "./pages/Meters";
import { PendingPage } from "./pages/Pending";
import { BillingPage } from "./pages/Billing";

const OWNER_TITLES: Record<string, { title: string; subtitle?: string }> = {
  home: { title: "Home", subtitle: "Today at a glance" },
  reports: { title: "Reports", subtitle: "Wages, payments & bata" },
  billing: { title: "Billing", subtitle: "RA bills, claims & documents" },
  meters: { title: "Meter details", subtitle: "Gas meter records per site" },
  settings: { title: "More", subtitle: "People, sites, rates & access" },
};

const SUPERVISOR_TITLES: Record<string, { title: string; subtitle?: string }> = {
  attendance: { title: "Attendance", subtitle: "Mark who worked, where" },
  bata: { title: "Bata", subtitle: "Cash given and spent" },
  meter: { title: "Meter details", subtitle: "Record gas meter per flat" },
  pending: { title: "Pending", subtitle: "Started but not finished" },
};

function OwnerApp() {
  const [tab, setTab] = useState("home");
  const meta = OWNER_TITLES[tab] ?? OWNER_TITLES.home;
  useBackLayer(tab !== "home", () => setTab("home"));
  return (
    <Layout tabs={OWNER_TABS} tab={tab} onTab={setTab} title={meta.title} subtitle={meta.subtitle}>
      {tab === "home" ? <HomePage /> : null}
      {tab === "reports" ? <ReportsPage /> : null}
      {tab === "billing" ? <BillingPage /> : null}
      {tab === "meters" ? <MetersPage /> : null}
      {tab === "settings" ? <MorePage /> : null}
    </Layout>
  );
}

function SupervisorApp() {
  const [tab, setTab] = useState("attendance");
  const meta = SUPERVISOR_TITLES[tab] ?? SUPERVISOR_TITLES.attendance;
  useBackLayer(tab !== "attendance", () => setTab("attendance"));
  return (
    <Layout tabs={SUPERVISOR_TABS} tab={tab} onTab={setTab} title={meta.title} subtitle={meta.subtitle}>
      {tab === "attendance" ? <SupervisorAttendancePage /> : null}
      {tab === "bata" ? <BataPage /> : null}
      {tab === "meter" ? <MeterDetailsPage /> : null}
      {tab === "pending" ? <PendingPage /> : null}
    </Layout>
  );
}

function Root() {
  const { ready, signedIn, profile } = useAuth();
  if (!isConfigured) return <SetupScreen />;
  if (!ready) return <Spinner />;
  if (!signedIn || !profile) return <LoginScreen />;
  return profile.role === "owner" ? <OwnerApp /> : <SupervisorApp />;
}

export default function App() {
  useEffect(() => {
    installBackGuard();
  }, []);
  return (
    <AuthProvider>
      <Root />
    </AuthProvider>
  );
}
