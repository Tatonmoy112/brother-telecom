"use client";

import { useState } from "react";
import { AdminSidebar } from "@/components/layout/admin-sidebar";
import { AdminTopbar } from "@/components/layout/admin-topbar";
import { AdminHorizontalNav } from "@/components/layout/admin-horizontal-nav";
import { useTheme } from "@/components/theme-provider";
import { cn } from "@/lib/utils/cn";

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { theme } = useTheme();

  const handleToggleSidebar = () => {
    if (window.innerWidth < 768) {
      setMobileOpen((current) => !current);
      return;
    }

    setCollapsed((current) => !current);
  };

  const isHorizontal = theme.layoutPosition === "top" || theme.layoutPosition === "bottom";
  const isRight = theme.layoutPosition === "right";
  const isBottom = theme.layoutPosition === "bottom";

  if (isHorizontal) {
    return (
      <div className="flex h-screen w-full flex-col overflow-hidden bg-surface">
        <div className="sticky top-0 z-30">
          <AdminTopbar onToggleSidebar={handleToggleSidebar} hideSidebarToggle />
        </div>
        {!isBottom && <AdminHorizontalNav isBottom={false} />}

        <div className="dashboard-content-scroll flex-1 overflow-y-auto overflow-x-clip p-4">
          <div className="min-h-full flex flex-col">
            <div className="flex-1">
              {children}
            </div>
            <footer className="bg-white px-6 py-3.5 shadow-[0_-4px_18px_rgba(39,59,82,0.02)] border-t border-slate-100 mt-4 -mx-4 -mb-4">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
                <div className="text-[11px] text-slate-500 text-center sm:text-left">
                  © 2026 <span className="text-brand-cyan font-semibold">Solution Studio</span>. All Rights Reserved.
                </div>

                <div className="text-[11px] text-slate-400 text-center sm:text-right">
                  Developed by{" "}
                  <a
                    href="https://solutionstudio.bd/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-brand-cyan hover:underline transition-all"
                  >
                    Solution Studio
                  </a>
                </div>
              </div>
            </footer>
          </div>
        </div>
        
        {isBottom && <AdminHorizontalNav isBottom={true} />}
      </div>
    );
  }

  return (
    <div className={cn("flex h-screen w-full overflow-hidden bg-surface", isRight ? "flex-row-reverse" : "")}>
      <AdminSidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-30">
          <AdminTopbar onToggleSidebar={handleToggleSidebar} />
        </div>
        <div className="dashboard-content-scroll min-w-0 flex-1 overflow-x-clip p-4">
          {children}
        </div>
        <footer className="bg-white px-6 py-3.5 shadow-[0_-4px_18px_rgba(39,59,82,0.02)] border-t border-slate-100">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="text-[11px] text-slate-500 text-center sm:text-left">
              © 2026 <span className="text-brand-cyan font-semibold">Solution Studio</span>. All Rights Reserved.
            </div>

            <div className="text-[11px] text-slate-400 text-center sm:text-right">
              Developed by{" "}
              <a
                href="https://solutionstudio.bd/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-brand-cyan hover:underline transition-all"
              >
                Solution Studio
              </a>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
