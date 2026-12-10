// Translate persisted meeting action states to the same visible labels as Sites.
export function memoActionStatus(status:string):string {
  switch(status){
    case 'not_started':return 'Belum dimulai';
    case 'in_progress':return 'Sedang berjalan';
    case 'pending':return 'Tertunda';
    case 'done':return 'Selesai';
    default:return status;
  }
}
