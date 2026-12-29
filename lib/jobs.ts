import { randomUUID } from "node:crypto";
import { list,read,update } from "../db/workspace";
import type { SourceCheck } from "../agents/molly/trace";
import type { ResearchRequest, ResearchResult } from "./contracts";
import { requestSchema } from "./contracts";
import { definition } from "./catalog";

export type Event = { name:string; detail:string; at:number; duration?:number; error?:string };
export type Job = {
  id:string; request:ResearchRequest; trigger:"manual"|"chat"|"scheduled"; at:number;
  status:"queued"|"running"|"complete"|"failed"; startedAt?:number; endedAt?:number;
  events:Event[]; error?:string; reportId?:string; title?:string;
};
export type Trace = (event:Event, checks?:SourceCheck[])=>Promise<void>;
export type Research = (job:Job,trace:Trace)=>Promise<ResearchResult>;
export type Publish = (job:Job,output:ResearchResult)=>Promise<string>;

export async function reserve(input:ResearchRequest,trigger:Job["trigger"],id:string=randomUUID()){
  const request=requestSchema.parse(input);
  const agent=definition(request.agent);
  if(agent.topic && !request.topic) throw new Error("Provide a research topic.");
  return update<Job>("jobs",id,existing=>existing??{
    id,request,trigger,at:Date.now(),status:"queued",events:[],
  });
}
export const jobById=(id:string)=>read<Job>("jobs",id);
export const checksFor=async(id:string)=>(await read<SourceCheck[]>("checks",id))??[];
export const recentJobs=async()=>(await list<Job>("jobs")).sort((a,b)=>b.at-a.at);

// Only the request which wins this transaction may start a specialist.
export async function execute(id:string,research:Research,publish:Publish){
  let claimed=false;
  const job=await update<Job>("jobs",id,current=>{
    if(!current)throw new Error("Missing reservation");
    if(current.status!=="queued")return current;
    claimed=true;
    return {...current,status:"running",startedAt:Date.now()};
  });
  if(!claimed)return job;
  const record:Trace=async(event,checks)=>{
    if(checks) await update("checks",id,()=>checks);
    await update<Job>("jobs",id,(j=job)=>({...j,events:[...j.events,event]}));
  };
  try{
    const result=await research(job,record);
    const reportId=await publish(job,result);
    return await update<Job>("jobs",id,(j=job)=>({...j,status:"complete",endedAt:Date.now(),reportId,title:result.name}));
  }catch(error){
    const message=error instanceof ResearchError?error.message:"Run failed. Check the data sources, model credentials and workspace connection.";
    return update<Job>("jobs",id,(j=job)=>({...j,status:"failed",endedAt:Date.now(),error:message}));
  }
}
export class ResearchError extends Error {}
