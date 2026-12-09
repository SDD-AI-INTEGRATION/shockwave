export const projectWorkbookMaxBytes=5*1024*1024;
export const projectWorkbookMime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type ProjectImportHistory={
  id:string; name:string; uploadedBy:string; uploadedAt:string; count:number;
  kind:'replacement'|'append';
};

export type ProjectImportHistoryView={activeId:string|null; entries:ProjectImportHistory[]};
