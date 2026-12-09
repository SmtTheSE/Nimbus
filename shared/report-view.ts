export interface ReportView {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  latestRevision: number;
  revisions: Array<{ revision: number; updatedAt: string }>;
  html: string;
  sharedUrl: string | null;
  sharedRevision: number | null;
  canShare: boolean;
  routineId: string | null;
  routineOptions: Array<{ id: string; name: string }>;
}
