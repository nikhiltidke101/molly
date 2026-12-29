import type { Specialist } from "./contracts";

export type Definition = {
  id: Specialist;
  title:string;
  description:string;
  group:"Monitoring"|"Research"|"Content";
  topic?:string;
  blueprint?:string;
};
export const catalog:Definition[]=[
  {id:"competitor_monitor",title:"Competitor monitor",group:"Monitoring",blueprint:"competitor-monitor",
   description:"Check the watchlist for product launches and releases in the last 24 hours."},
];
export function definition(id:string){
  const agent=catalog.find(entry=>entry.id===id);
  if(!agent) throw new Error("Unknown specialist");
  return agent;
}
