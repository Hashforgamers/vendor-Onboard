'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib';
import { useMember } from '../ui';

type NotificationContext = {context:string;enabled:boolean;fallback_title:string;fallback_message:string;updated_at?:string};
export default function NotificationContextPage(){
 const editable=useMember().can('settings.write');
 const [form,setForm]=useState<NotificationContext|null>(null);const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');const [message,setMessage]=useState('');
 const [preview,setPreview]=useState<{title:string;message:string;source:string}|null>(null);
 const load=useCallback(async()=>{const result=await apiRequest<{data:NotificationContext}>('admin/notification-context');setForm(result.data);},[]);
 useEffect(()=>{void load().catch(e=>setError(e.message));},[load]);
 async function action(previewOnly:boolean){if(!form)return;setBusy(true);setError('');setMessage('');setPreview(null);try{
  if(previewOnly){const result=await apiRequest<{data:{title:string;message:string;source:string}}>('admin/notification-context/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(form)});setPreview(result.data);}
  else{const result=await apiRequest<{data:NotificationContext}>('admin/notification-context',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(form)});setForm(result.data);setMessage('Saved. The next cron run will use this context.');}
 }catch(e){setError(e instanceof Error?e.message:'Unable to update notification context.');}finally{setBusy(false);}}
 return <section className="page-stack"><div className="hero-row compact-hero"><div><h1>Push notifications</h1><p>Set the context used by AI for the scheduled gamer notifications.</p></div></div>
 {error&&<div role="alert" className="action-notice bad">{error}</div>}{message&&<div role="status" className="action-notice good">{message}</div>}
 {!form?<section className="e2e-card"><p>{error?'Settings could not be loaded.':'Loading notification settings…'}</p>{error&&<button onClick={()=>void load().catch(e=>setError(e.message))}>Retry</button>}</section>:
 <form className="e2e-card" onSubmit={e=>{e.preventDefault();void action(false);}}>
 <h2>Campaign context</h2>{!editable&&<div className="action-notice">Your role can view and preview this context. Saving changes needs an Admin or Owner account.</div>}<fieldset className="cx-fieldset-plain" disabled={!editable}><label className="campaign-toggle"><input type="checkbox" checked={form.enabled} disabled={busy} onChange={e=>setForm({...form,enabled:e.target.checked})}/> Enable scheduled notifications</label>
 <label>Context<textarea disabled={busy} required rows={9} maxLength={6000} value={form.context} onChange={e=>{setForm({...form,context:e.target.value});setPreview(null);}} placeholder="Describe what to promote, audience, tone, language, call to action, and verified offers. Example: Encourage gamers to plan a cafe session with their squad. Do not mention discounts or seat availability." /></label>
 <p>{form.context.length}/6,000 characters. Include only confirmed prices, offers and dates.</p>
 <h3>Fallback message</h3><div className="form-grid-compact two"><label>Title<input disabled={busy} required maxLength={80} value={form.fallback_title} onChange={e=>(setPreview(null),setForm({...form,fallback_title:e.target.value}))}/></label><label className="campaign-fallback-message">Message<textarea disabled={busy} required maxLength={200} value={form.fallback_message} onChange={e=>(setPreview(null),setForm({...form,fallback_message:e.target.value}))}/></label></div></fieldset>
 <div className="inline-actions"><button type="button" disabled={busy||!form.context.trim()} onClick={()=>void action(true)}>Generate preview</button>{editable&&<button type="submit" className="action-button primary" disabled={busy}>{busy?'Working…':'Save settings'}</button>}</div>
 <p>Preview uses the text in this form and sends no FCM messages. Saving changes the next cron run; the existing cron schedule and 06:00–22:00 IST window remain in place. Pausing stops new and queued runs; a dispatch already sending may finish.</p>
 {form.updated_at&&<small>Last saved: {new Date(form.updated_at).toLocaleString()}</small>}
 {preview&&<section className="action-notice good"><strong>{preview.source==='fallback'?'Fallback preview · AI unavailable':'AI preview'}</strong><h3>{preview.title}</h3><p>{preview.message}</p><small>This preview has not been sent.</small></section>}
 </form>}</section>;
}

