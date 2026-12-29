import { runBlueprint } from "../agents/molly/run";
import type { Research } from "./jobs";
import { ResearchError } from "./jobs";
import type { ResearchResult } from "./contracts";

export const monitor:Research = async(job,record)=>{
  let seen=0;
  const {report,markdown}=await runBlueprint("competitor-monitor",{
    id:job.id,
    trigger:job.trigger==="chat"?{tool:"generate_report"}:job.trigger==="manual"?"dashboard":"scheduled",
    async onRun(run,checks){
      const tools=run.steps.flatMap(step=>step.tools??[]);
      for(const call of tools.slice(seen)){
        await record({
          name:call.name,at:call.startedAt,duration:call.finishedAt-call.startedAt,error:call.error,
          detail:call.batch?`${call.batch.read} read · ${call.batch.failed} failed`:call.artifact??"",
        },checks.map(check=>({...check,evidence:undefined})));
      }
      seen=tools.length;
      if(run.error) throw new ResearchError(run.error);
    }
  });
  const sources:NonNullable<ResearchResult["sources"]>=[];
  const citations:ResearchResult["citations"]=[];
  let text=markdown;
  for (const company of report.companies) for (const source of company.sources) for (const item of source.items){
    if(!item.passage) continue;
    const n=sources.push({url:item.url,text:item.passage,at:source.startedAt??report.at});
    citations.push({versionId:job.id, locator:"web:"+n});
    const link="](<"+item.url+">) · "+item.date;
    const index=text.indexOf(link);
    if(index>=0)text=text.slice(0,index)+"](<"+item.url+">) ["+n+"] · "+item.date+text.slice(index+link.length);
  }
  return {name:report.title??"Competitor updates",text,citations,sources};
};
