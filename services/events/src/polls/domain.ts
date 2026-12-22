export function tally(options:string[],votes:Record<string,number>,closed:boolean){
  const counts=options.map(()=>0);
  for(const i of Object.values(votes))counts[i]++;
  const best=Math.max(...counts);
  const winners=options.filter((_,i)=>counts[i]===best && best>0);
  return {options,counts,closed,tie:closed&&winners.length>1,winner:closed&&winners.length===1?winners[0]:''};
}