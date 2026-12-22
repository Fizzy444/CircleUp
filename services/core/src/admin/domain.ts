export function coordinates(lat:number,lon:number){
  return Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
}
export function radius(meters:number){
  return Number.isInteger(meters)&&meters>=1&&meters<=100000;
}