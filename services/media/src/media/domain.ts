export function accepts(type:string, size:bigint, used:bigint, quota:bigint){
  return ['image/jpeg','image/png','image/webp'].includes(type) && size>0n && size<=10485760n && used+size<=quota;
}
export function manages(role:string){ return role==='OWNER'||role==='ADMIN'; }
