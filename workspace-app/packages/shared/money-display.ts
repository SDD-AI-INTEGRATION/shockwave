// Presentation only. Inputs, exports and persisted values remain full Rupiah.
const formatter=new Intl.NumberFormat('id-ID',{maximumFractionDigits:2,useGrouping:true});
export const dashboardWholeNumber=new Intl.NumberFormat('id-ID',{maximumFractionDigits:0});
export function dashboardRupiah(amount:number|bigint|string|null,whole=false):string {
  return rupiahJuta(amount,whole).replace(/Rp | juta$/g,'');
}
export function rupiahJuta(amount:number|bigint|string|null,whole=false):string {
  // This formatter is also passed directly to Array.map, which passes an index.
  const roundToWhole=whole===true;
  if(amount===null)return '—';
  if(typeof amount==='number'&&!Number.isFinite(amount))return '—';
  // Decimal strings from PostgreSQL and integer BigInts must not lose precision.
  if(typeof amount==='number')return (amount<0&&(!roundToWhole||amount<=-500_000)?'-':'')+'Rp '+(roundToWhole?dashboardWholeNumber:formatter).format(Math.abs(amount)/1_000_000)+' juta';
  const match=/^(-?)(\d+)(?:\.(\d+))?$/.exec(String(amount));
  if(!match)return '—';
  const [,sign,integer]=match;
  if(roundToWhole){
    const rounded=(BigInt(integer)+500000n)/1000000n;
    return (rounded===0n?'':sign)+'Rp '+dashboardWholeNumber.format(rounded)+' juta';
  }
  const hundredths=(BigInt(integer)+5000n)/10000n;
  const fraction=String(hundredths%100n).padStart(2,'0').replace(/0+$/,'');
  return sign+'Rp '+(hundredths/100n).toLocaleString('id-ID')+(fraction?','+fraction:'')+' juta';
}
