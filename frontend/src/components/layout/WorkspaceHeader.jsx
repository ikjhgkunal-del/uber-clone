import { NavLink, Link, useLocation } from "react-router-dom";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Bell,
  CarFront,
  ReceiptText,
  UserRound,
  ChevronDown,
  LogOut,
  Wallet,
  ShieldCheck,
  MapPin,
  SlidersHorizontal,
  Navigation,
  ArrowLeft,
} from "lucide-react";
import { UberLogo } from "../common/BrandLogos";
import NotificationBadge from "../common/NotificationBadge";
import "../../styles/workspace.css";

export const accountPage = (pathname) =>
  /\/(account|profile|security|privacy|places|preferences|vehicles)(\/|$)/.test(
    pathname,
  );
export default function WorkspaceHeader({
  driver = false,
  name,
  onSignOut,
  leaving,
  children,
}) {
  const base = driver ? "/driver" : "/passenger",
    { pathname } = useLocation();
  const account = accountPage(pathname);
  const links = [
    [base + "/account", UserRound, "Manage account"],
    [base + "/profile", UserRound, driver ? "Driver details" : "Personal info"],
    [base + "/security", ShieldCheck, "Security"],
    [
      base + "/payments",
      Wallet,
      driver ? "Trip payments" : "Wallet & payments",
    ],
    ...(driver
      ? [
          [base + "/vehicles", CarFront, "Vehicles"],
          [base + "/availability", Navigation, "Availability"],
        ]
      : [
          [base + "/places", MapPin, "Saved places"],
          [base + "/preferences", SlidersHorizontal, "Ride preferences"],
        ]),
  ];
  return (
    <header className={"app-header" + (account ? " account-header" : "")}>
      <Link to={base} className="app-wordmark" aria-label="Uber Clone home">
        <UberLogo />
        {account && <span>Account</span>}
      </Link>
      <nav
        className="app-primary-nav"
        aria-label={driver ? "Driver navigation" : "Rider navigation"}
      >
        <Link
          to={base}
          className={
            pathname === base ||
            pathname === base + "/book" ||
            pathname === base + "/requests"
              ? "active"
              : ""
          }
        >
          <CarFront size={20} />
          {driver ? "Drive" : "Ride"}
        </Link>
        <NavLink to={base + "/ride"}>
          <Navigation size={18} />
          <span>Current ride</span>
        </NavLink>
        {driver && (
          <NavLink to={base + "/payments"}>
            <Wallet size={19} />
            <span>Payments</span>
          </NavLink>
        )}
      </nav>
      <div className="app-header-actions">
        {children}
        <Link
          to={base + "/notifications"}
          className="header-icon"
          aria-label="Notifications"
        >
          <Bell size={21} />
          <NotificationBadge />
        </Link>
        <NavLink to={base + "/history"} className="activity-link">
          <ReceiptText size={18} />
          <span>Activity</span>
        </NavLink>
        <Menu.Root>
          <Menu.Trigger
            className="account-menu-trigger"
            aria-label="Open account menu"
          >
            <span className="header-avatar">
              <UserRound size={21} />
            </span>
            <ChevronDown size={16} />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content
              className="account-menu"
              align="end"
              sideOffset={12}
              collisionPadding={12}
            >
              <Menu.Label className="account-menu-name">
                {name || "Your account"}
                <small>{driver ? "Driver" : "Rider"} account</small>
              </Menu.Label>
              <Menu.Separator className="account-menu-separator" />
              {links.map(([to, Icon, label]) => (
                <Menu.Item asChild key={to}>
                  <Link to={to}>
                    <span>{label}</span>
                    <Icon size={19} />
                  </Link>
                </Menu.Item>
              ))}
              <Menu.Separator className="account-menu-separator" />
              <Menu.Item disabled={leaving} onSelect={onSignOut}>
                {leaving ? "Signing out…" : "Sign out"}
                <LogOut size={19} />
              </Menu.Item>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </div>
    </header>
  );
}
export function AccountNavigation({ driver = false }) {
  const base = driver ? "/driver" : "/passenger";
  const items = [
    [base + "/account", "Home"],
    [base + "/profile", "Personal info"],
    [base + "/security", "Security"],
    [base + "/privacy", "Privacy & data"],
  ];
  return (
    <aside className="account-navigation">
      <nav aria-label="Account settings">
        {items.map(([to, label]) => (
          <NavLink to={to} key={to}>
            {label}
          </NavLink>
        ))}
        <div className="account-nav-divider" />
        {(driver
          ? [
              [base + "/vehicles", "Vehicles"],
              [base + "/availability", "Availability"],
            ]
          : [
              [base + "/places", "Saved places"],
              [base + "/preferences", "Ride preferences"],
            ]
        ).map(([to, label]) => (
          <NavLink to={to} key={to}>
            {label}
          </NavLink>
        ))}
        <Link to={base} className="account-back">
          <ArrowLeft size={16} />
          {driver ? "Back to driving" : "Back to rides"}
        </Link>
      </nav>
    </aside>
  );
}
