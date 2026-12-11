import {pillars} from './domain';
import {snapshotConclusion,snapshotOperationalCategory,snapshotPillarValue,type SnapshotRow} from './portfolio-snapshot';

export type SnapshotAmount=string|number|bigint|null|undefined;
type ExactAmount={negative:boolean;whole:string;fraction:string};
const collator=new Intl.Collator('id',{numeric:true});
const dateFormatter=new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const dayMilliseconds=86_400_000;

// PostgreSQL money stays decimal text. Do not convert it through Number when
// ordering or disclosing a value beyond JavaScript's safe integer range.
function exactAmount(value:SnapshotAmount):ExactAmount|null {
  if(value===null||value===undefined||typeof value==='number'&&!Number.isFinite(value))return null;
  let text=String(value).trim();
  if(typeof value==='number'&&/[eE]/.test(text)){
    const [mantissa,exponent]=text.toLowerCase().split('e');
    const negative=mantissa.startsWith('-');
    const [whole,fraction='']=mantissa.replace(/^-/, '').split('.');
    const digits=whole+fraction,position=whole.length+Number(exponent);
    text=(negative?'-':'')+(position<=0?'0.'+'0'.repeat(-position)+digits:position>=digits.length?digits+'0'.repeat(position-digits.length):digits.slice(0,position)+'.'+digits.slice(position));
  }
  const match=/^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text);
  if(!match)return null;
  const whole=match[2].replace(/^0+(?=\d)/,''),fraction=(match[3]??'').replace(/0+$/,'');
  return {negative:match[1]==='-'&&(whole!=='0'||Boolean(fraction)),whole,fraction};
}
function compareExact(left:ExactAmount,right:ExactAmount):number {
  if(left.negative!==right.negative)return left.negative?-1:1;
  const sign=left.negative?-1:1;
  if(left.whole.length!==right.whole.length)return sign*(left.whole.length-right.whole.length);
  if(left.whole!==right.whole)return sign*(left.whole<right.whole?-1:1);
  const length=Math.max(left.fraction.length,right.fraction.length);
  const a=left.fraction.padEnd(length,'0'),b=right.fraction.padEnd(length,'0');
  return a===b?0:sign*(a<b?-1:1);
}
export function snapshotFullRupiah(value:SnapshotAmount):string {
  const amount=exactAmount(value);
  if(!amount)return '—';
  return (amount.negative?'-':'')+'Rp '+BigInt(amount.whole).toLocaleString('id-ID')+(amount.fraction?','+amount.fraction:'');
}
export function snapshotSmallNegative(value:SnapshotAmount):boolean {
  const amount=exactAmount(value);
  return Boolean(amount?.negative&&compareExact({...amount,negative:false},{negative:false,whole:'5000',fraction:''})<0);
}

/** Return an unambiguous UTC calendar date, never a locale-dependent parse. */
export function snapshotDateKey(value:unknown):number|null {
  if(typeof value==='number'){
    if(!Number.isFinite(value))return null;
    const day=Math.floor(value);
    // Excel's fictitious 1900-02-29 (serial 60) cannot be a calendar date.
    if(day<1||day>2_958_465||day===60)return null;
    return (day-(day<60?25_568:25_569))*dayMilliseconds;
  }
  if(typeof value!=='string')return null;
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if(!match)return null;
  const year=Number(match[1]),month=Number(match[2]),day=Number(match[3]);
  if(year<1000||year>9999||month<1||month>12||day<1||day>31)return null;
  const date=new Date(Date.UTC(year,month-1,day));
  return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?date.getTime():null;
}
export function snapshotDateLabel(value:unknown):string {
  const date=snapshotDateKey(value);
  return date===null?'—':dateFormatter.format(date);
}

function textValue(value:unknown):string|null {
  const text=String(value??'').trim().normalize('NFKC');
  return !text||/^[—–-]$/.test(text)?null:text;
}
type SortValue=string|number|ExactAmount|null;
const textColumns:Record<string,number>={name:2,alias:3,customer:4,division:5,subpillar:7,sales:27,pm:28,owner:29,'contract-note':33};
const moneyColumns={contract:'contract_amount',actual:'actual_amount',paid:'paid_through_cutoff',revenue:'actual_amount'} as const;
function sortValue(row:SnapshotRow,id:string):SortValue {
  if(Object.hasOwn(textColumns,id))return textValue(row.source_values[textColumns[id]]);
  if(Object.hasOwn(moneyColumns,id))return exactAmount(row[moneyColumns[id as keyof typeof moneyColumns]]);
  const invoice=/^invoice-(\d|1[01])$/.exec(id);
  if(invoice)return exactAmount(row.monthly_amounts[Number(invoice[1])]);
  switch(id){
    case 'code':return textValue(row.project_code);
    case 'number':return row.source_row;
    case 'start':return snapshotDateKey(row.source_values[8]);
    case 'end':return snapshotDateKey(row.source_values[9]);
    case 'pillar':return textValue(snapshotPillarValue(row.source_values[6])??row.source_values[6]);
    case 'status':return textValue(row.source_values[24])===null?null:snapshotOperationalCategory('status',row.source_values[24]);
    case 'billing':return textValue(row.source_values[25])===null?null:snapshotOperationalCategory('billing',row.source_values[25]);
    case 'docs':return textValue(row.source_values[26])===null?null:snapshotOperationalCategory('docs',row.source_values[26]);
    case 'conclusion':return snapshotConclusion(row.source_values[30]);
    case 'pm-unit':return row.pm_unit?textValue(row.pm_unit.name+' ('+row.pm_unit.code+')'):null;
    case 'last-week':return row.source_values.length>32?textValue(row.source_values[31]):null;
    case 'current-week':
    case 'note':return textValue(row.source_values[row.source_values.length>32?32:31]);
    default:return null;
  }
}
function compareValue(left:SortValue,right:SortValue,id:string):number {
  if(typeof left==='number'&&typeof right==='number')return left-right;
  if(left&&right&&typeof left==='object'&&typeof right==='object')return compareExact(left,right);
  if(id==='pillar'){
    const rank=(value:SortValue)=>{const index=pillars.indexOf(value as typeof pillars[number]);return index<0?pillars.length:index};
    const difference=rank(left)-rank(right);
    if(difference)return difference;
  }
  return collator.compare(String(left),String(right));
}

/** Stable full-result ordering shared by table, drawer and workbook export. */
export function sortSnapshotRows(rows:SnapshotRow[],sort:{id:string;direction:number}):SnapshotRow[] {
  if(!sort.id)return [...rows];
  const direction=sort.direction<0?-1:1;
  return rows.map((row,index)=>({row,index,value:sortValue(row,sort.id)})).sort((a,b)=>{
    // Unknown/missing values remain last in either direction; ties preserve source order.
    if(a.value===null||b.value===null)return Number(a.value===null)-Number(b.value===null)||a.index-b.index;
    return direction*compareValue(a.value,b.value,sort.id)||a.index-b.index;
  }).map(item=>item.row);
}
