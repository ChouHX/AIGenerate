import { useMemo } from "react";
import { ArrowRight, Folder, Loader2 } from "lucide-react";
import { STORES, getTodayDateString } from "../config/stores";
import type { GenerationJob, StoreRecord } from "../types";
import { splitRecordImages } from "../services/recordStorage";
import { Card } from "./ui/card";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";

interface StoreOverviewProps {
  records: StoreRecord[];
  jobs: GenerationJob[];
  search: string;
  onEnterStore: (storeId: string) => void;
}

const FOLDER_STYLE: Record<string, { tab: string; body: string; badge: string; icon: string }> = {
  emerald: {
    tab: "bg-emerald-500",
    body: "group-hover:border-emerald-300",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200/70",
    icon: "bg-emerald-100 text-emerald-700",
  },
  teal: {
    tab: "bg-teal-500",
    body: "group-hover:border-teal-300",
    badge: "bg-teal-50 text-teal-700 border-teal-200/70",
    icon: "bg-teal-100 text-teal-700",
  },
  sky: {
    tab: "bg-sky-500",
    body: "group-hover:border-sky-300",
    badge: "bg-sky-50 text-sky-700 border-sky-200/70",
    icon: "bg-sky-100 text-sky-700",
  },
  blue: {
    tab: "bg-blue-500",
    body: "group-hover:border-blue-300",
    badge: "bg-blue-50 text-blue-700 border-blue-200/70",
    icon: "bg-blue-100 text-blue-700",
  },
  indigo: {
    tab: "bg-indigo-500",
    body: "group-hover:border-indigo-300",
    badge: "bg-indigo-50 text-indigo-700 border-indigo-200/70",
    icon: "bg-indigo-100 text-indigo-700",
  },
  violet: {
    tab: "bg-violet-500",
    body: "group-hover:border-violet-300",
    badge: "bg-violet-50 text-violet-700 border-violet-200/70",
    icon: "bg-violet-100 text-violet-700",
  },
  purple: {
    tab: "bg-purple-500",
    body: "group-hover:border-purple-300",
    badge: "bg-purple-50 text-purple-700 border-purple-200/70",
    icon: "bg-purple-100 text-purple-700",
  },
  amber: {
    tab: "bg-amber-500",
    body: "group-hover:border-amber-300",
    badge: "bg-amber-50 text-amber-700 border-amber-200/70",
    icon: "bg-amber-100 text-amber-700",
  },
  orange: {
    tab: "bg-orange-500",
    body: "group-hover:border-orange-300",
    badge: "bg-orange-50 text-orange-700 border-orange-200/70",
    icon: "bg-orange-100 text-orange-700",
  },
  rose: {
    tab: "bg-rose-500",
    body: "group-hover:border-rose-300",
    badge: "bg-rose-50 text-rose-700 border-rose-200/70",
    icon: "bg-rose-100 text-rose-700",
  },
};

export function StoreOverview({ records, jobs, search, onEnterStore }: StoreOverviewProps) {
  const today = getTodayDateString();

  const statsByStore = useMemo(() => {
    const map: Record<
      string,
      {
        records: StoreRecord[];
        generatedCount: number;
        todayCount: number;
        activeJobs: number;
        latest?: StoreRecord;
      }
    > = {};
    for (const s of STORES) {
      map[s.id] = { records: [], generatedCount: 0, todayCount: 0, activeJobs: 0 };
    }
    for (const rec of records) {
      const bucket = map[rec.storeId];
      if (!bucket) continue;
      bucket.records.push(rec);
      const { generatedImages } = splitRecordImages(rec);
      bucket.generatedCount += generatedImages.length;
      if (rec.effectiveDate === today) bucket.todayCount += 1;
      if (!bucket.latest || rec.createdAt > bucket.latest.createdAt) {
        bucket.latest = rec;
      }
    }
    for (const job of jobs) {
      const bucket = map[job.storeId];
      if (!bucket || job.savedRecordId) continue;
      if (
        job.status === "queued" ||
        job.status === "analyzing" ||
        job.status === "planning" ||
        job.status === "generating"
      ) {
        bucket.activeJobs += 1;
      }
    }
    for (const s of STORES) {
      map[s.id].records.sort((a, b) => b.createdAt - a.createdAt);
    }
    return map;
  }, [records, jobs, today]);

  const filteredStores = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return STORES;
    return STORES.filter((s) => s.name.toLowerCase().includes(q));
  }, [search]);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto px-3.5 sm:px-8 py-4 sm:py-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
          {filteredStores.map((store) => {
            const stat = statsByStore[store.id];
            const style = FOLDER_STYLE[store.accent] || FOLDER_STYLE.blue;
            return (
              <div key={store.id} className="group flex flex-col">
                {/* Visual folder tab */}
                <div className="flex items-end pl-3">
                  <div
                    className={`h-2.5 w-20 rounded-t-lg opacity-85 group-hover:opacity-100 transition ${style.tab}`}
                  />
                </div>
                <Card
                  onClick={() => onEnterStore(store.id)}
                  className={`flex-1 rounded-tl-none hover:shadow-md transition cursor-pointer p-3.5 sm:p-4 flex flex-col justify-between gap-3 ${style.body}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 ${style.icon}`}
                      >
                        <Folder className="w-4 h-4 sm:w-5 sm:h-5" />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-sm sm:text-base font-bold text-foreground truncate group-hover:text-primary transition">
                          {store.name}
                        </h2>
                        <div className="text-[11px] text-muted-foreground tabular-nums truncate">
                          {stat.latest
                            ? `最近：${stat.latest.effectiveDate} ${stat.latest.effectivePeriod}`
                            : "暂无归档记录"}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {stat.activeJobs > 0 && (
                        <Badge variant="info" className="tabular-nums">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>{stat.activeJobs}</span>
                        </Badge>
                      )}
                      <Badge className={`shrink-0 ${style.badge}`}>
                        {stat.records.length} 条
                      </Badge>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="text-[11px] text-muted-foreground truncate tabular-nums">
                      今日 {stat.todayCount} 条 · 共 {stat.generatedCount} 张图
                    </div>
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEnterStore(store.id);
                      }}
                      className="shrink-0 group-hover:bg-primary group-hover:text-primary-foreground transition-colors"
                    >
                      <span>查看归档</span>
                      <ArrowRight className="w-3 h-3" />
                    </Button>
                  </div>
                </Card>
              </div>
            );
          })}
        </div>

        {filteredStores.length === 0 && (
          <div className="text-center py-12 text-muted-foreground text-sm">
            未找到匹配「{search}」的门店文件夹
          </div>
        )}
      </div>
    </div>
  );
}
