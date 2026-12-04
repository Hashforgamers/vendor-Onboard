'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib';
import { useMember } from '../ui';

type KioskRelease = {id:number; version:string; source_url:string; download_url:string; notes:string; active:boolean};
export default function KioskReleasesPage() {
  const editable = useMember().can('settings.write');
  const [rows,setRows]=useState<KioskRelease[]>([]);
  const [form,setForm]=useState({version:'',source_url:'',download_url:'',notes:''});
  const [error,setError]=useState(''); const [message,setMessage]=useState(''); const [busy,setBusy]=useState(false);
  const load=useCallback(async()=>{const result=await apiRequest<{data:KioskRelease[]}>('admin/kiosk-releases');setRows(result.data);},[]);
  useEffect(()=>{void load().catch(e=>setError(e.message));},[load]);
  async function run(id?:number){setBusy(true);setError('');setMessage('');try{
    await apiRequest(id ? `admin/kiosk-releases/${id}/activate` : 'admin/kiosk-releases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(id?{}:form)});
    await load();setMessage(id?'Active download updated for cafes.':'Draft saved. Activate it when the download is ready.');
    if(!id)setForm({version:'',source_url:'',download_url:'',notes:''});
  }catch(e){setError(e instanceof Error?e.message:'Release update failed.');}finally{setBusy(false);}}
  return <section className="page-stack"><div className="hero-row compact-hero"><div><h1>Kiosk releases</h1><p>Manage the Windows kiosk download offered to gaming cafes.</p></div></div>
    {error&&<div role="alert" className="action-notice bad">{error}</div>}{message&&<div role="status" className="action-notice good">{message}</div>}
    {!editable?<div className="action-notice">Your role can view kiosk releases. Publishing a release needs an Admin or Owner account.</div>:null}
    {editable&&<form className="e2e-card" onSubmit={e=>{e.preventDefault();void run();}}><h2>Add or edit a draft</h2><div className="form-grid-compact two">
    <label>Version<input required maxLength={80} value={form.version} onChange={e=>setForm({...form,version:e.target.value})} placeholder="1.2.0" /></label>
    <label>GitHub build or source link (optional)<input type="url" value={form.source_url} onChange={e=>setForm({...form,source_url:e.target.value})} placeholder="https://github.com/owner/repo/actions/runs/..." /></label>
    <label>Installer download link<input type="url" value={form.download_url} onChange={e=>setForm({...form,download_url:e.target.value})} placeholder="https://drive.google.com/file/d/FILE_ID/view" /></label>
    <label>Release notes<textarea maxLength={10000} value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})} /></label></div>
    <p>Upload the compiled installer ZIP, EXE or MSI to Google Drive and paste its file share link. Set General access to Anyone with the link, Viewer, and allow downloads. GitHub Release asset links also work. Test the link in a signed-out browser before activating.</p>
    <button className="action-button primary" disabled={busy} type="submit">{busy?'Saving…':'Save draft'}</button></form>}
    <section className="e2e-card"><h2>Version history</h2>{rows.length===0&&!error&&<p>No releases saved.</p>}{rows.map(row=><article key={row.id} className="hero-row compact-hero"><div><h3>{row.version} {row.active?'· Active':'· Inactive'}</h3><p style={{whiteSpace:'pre-wrap'}}>{row.notes}</p>{row.source_url&&<a href={row.source_url} target="_blank" rel="noopener noreferrer">Build reference</a>}{row.download_url&&<> · <a href={row.download_url} target="_blank" rel="noopener noreferrer">Download</a></>}</div><div className="inline-actions">{editable&&!row.active&&<><button disabled={busy} onClick={()=>setForm({version:row.version,source_url:row.source_url,download_url:row.download_url,notes:row.notes})}>Edit draft</button><button disabled={busy||!row.download_url} onClick={()=>void run(row.id)}>Make active</button></>}</div></article>)}</section>
  </section>;
}

