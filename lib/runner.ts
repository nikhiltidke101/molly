import { putText } from "../db/workspace";
import { execute, reserve, type Research, type Publish } from "./jobs";
import { monitor } from "./monitor";

const research:Research=async(job,trace)=>{
  if(job.request.agent==="competitor_monitor") return monitor(job,trace);
  throw new Error("Unknown specialist");
};
const publish:Publish=async(job,output)=>{
  await putText(job.id,JSON.stringify(output));
  return job.id;
};
export const runJob=(id:string)=>execute(id,research,publish);
export async function runScheduled(name:string,occurrence:string){
  if(name!=="competitor-monitor")throw new Error("Unknown schedule");
  const job=await reserve({agent:"competitor_monitor",topic:"",versionIds:[]},"scheduled",name+"-"+Date.parse(occurrence));
  return void await runJob(job.id);
}
