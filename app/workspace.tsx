"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Archive, Bot, PanelLeft, Search, SquarePen, Target, X } from "lucide-react";
import type { NavData } from "./navigation-data";
import styles from "./workspace.module.css";

const destinations = [
  ["Store","/store",Archive],["Agents","/agents",Bot],["Goals","/goals",Target]
] as const;
export function MollyFace({size=32}:{size?:number}) {
  return <svg aria-hidden="true" viewBox="0 0 42 38" style={{width:size,height:size}}>
    <path d="M3 34 Q2 3 21 3 Q40 3 39 34 Q39 36 37 36 H5 Q3 36 3 34Z" fill="#9de2c1" stroke="#26242b" strokeWidth="2.4"/>
    <circle cx="14" cy="23" r="2" fill="#26242b"/><circle cx="28" cy="23" r="2" fill="#26242b"/>
  </svg>
}

export function Workspace({ children,chats,counts }:NavData & {children:React.ReactNode}) {
  const path=usePathname();
  const [collapsed,setCollapsed]=useState(false);
  const [drawer,setDrawer]=useState(false);
  const [search,setSearch]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const open=useRef<HTMLButtonElement>(null);
  const legacy=/^\/(reports?|blueprint)(\/|$)/.test(path);
  useEffect(()=>{
    function handle(e:KeyboardEvent){
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){
        e.preventDefault();
        setCollapsed(false);
        setDrawer(matchMedia("(max-width: 760px)").matches);
        requestAnimationFrame(()=>input.current?.focus());
      }
      if(e.key==="Escape"&&!document.querySelector("dialog[open]")){
        setDrawer(false);
        setSearch("");
        open.current?.focus();
      }
    }
    window.addEventListener("keydown",handle);
    return ()=>window.removeEventListener("keydown",handle);
  },[]);
  const q=search.toLowerCase().trim();
  const history=chats.filter(c=>c.title.toLowerCase().includes(q));
  const close=()=>{setDrawer(false);setSearch("")};
  return <div className={styles.shell} data-collapsed={collapsed} data-drawer={drawer}>
    {drawer&&<button className={styles.shade} aria-label="Close menu" onClick={close}/>}
    <aside className={styles.side} aria-label="Workspace">
      <div className={styles.identity}><MollyFace size={29}/>Molly
        <button aria-label="Collapse sidebar" onClick={()=>{setCollapsed(true);setDrawer(false);requestAnimationFrame(()=>open.current?.focus())}}><PanelLeft/></button>
      </div>
      <label className={styles.find}><Search/><input ref={input} aria-label="Search workspace" placeholder="Search…" value={search} onChange={e=>setSearch(e.target.value)}/>{search?<button aria-label="Clear" onClick={()=>setSearch("")}><X/></button>:<kbd>⌘K</kbd>}</label>
      <Link onClick={close} href="/chat" className={styles.newChat}><SquarePen/> New chat</Link>
      <div className={styles.links}>
        {destinations.filter(([name])=>name.toLowerCase().includes(q)).map(([name,url,Icon])=>
          <Link key={url} href={url} onClick={close} aria-current={path===url||path.startsWith(url+"/")?"page":undefined}><Icon/>{name}<small>{counts[name]}</small></Link>)}
        {q&&<Link onClick={close} href={"/store?q="+encodeURIComponent(search)}><Search/>Search files</Link>}
      </div>
      <div className={styles.history}>
        {history.length>0&&<strong>{q?"Conversations":"Recent chats"}</strong>}
        {history.map(c=><Link key={c.id} href={"/chat/"+c.id} onClick={close} aria-current={path==="/chat/"+c.id?"page":undefined}>{c.title}</Link>)}
      </div>
      <div className={styles.owner}><span>N</span>Nikhil <small>DevRev</small></div>
    </aside>
    <div className={styles.surface} inert={drawer}>
      <button ref={open} className={styles.open} aria-label="Open sidebar" onClick={()=>{setCollapsed(false);setDrawer(matchMedia("(max-width: 760px)").matches);requestAnimationFrame(()=>input.current?.focus())}}><PanelLeft/></button>
      <main className={legacy?"wrap":styles.content}>{children}</main>
    </div>
  </div>
}
