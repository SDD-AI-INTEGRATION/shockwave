// Serializable helper shared by isolated recovery and restore drill. Only
// canonical UUID paths are allowed. Pre-015 backups legitimately have no table.
export async function verifyRestoredWorkbooks(db,root){
  const {readFile}=await import('node:fs/promises');
  const {createHash}=await import('node:crypto');
  const {join}=await import('node:path');
  const {rows:[schema]}=await db.query("SELECT to_regclass('portfolio_snapshot_files') AS name");
  if(!schema?.name)return 0;
  const {rows}=await db.query('SELECT snapshot_id,storage_key,size_bytes,checksum FROM portfolio_snapshot_files ORDER BY snapshot_id');
  for(const row of rows){
    if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(row.snapshot_id)||
      row.storage_key!=='workbooks/'+row.snapshot_id+'.xlsx'||!/^[a-f0-9]{64}$/.test(row.checksum)||
      !Number.isSafeInteger(Number(row.size_bytes))||Number(row.size_bytes)<1||Number(row.size_bytes)>5242880)
      throw Error('Workbook metadata mismatch');
    let bytes;
    try{bytes=await readFile(join(root,row.storage_key));}catch{throw Error('Workbook missing: '+row.snapshot_id);}
    if(bytes.length!==Number(row.size_bytes)||createHash('sha256').update(bytes).digest('hex')!==row.checksum)
      throw Error('Workbook checksum or size mismatch: '+row.snapshot_id);
  }
  return rows.length;
}
