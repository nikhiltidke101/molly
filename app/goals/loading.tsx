import s from "./goals.module.css";

export default function Loading() {
  return <div className={s.page} role="status">Opening goals…</div>;
}
