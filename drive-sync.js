(function(root){
const API='https://www.googleapis.com/drive/v3';
const UPLOAD='https://www.googleapis.com/upload/drive/v3';
const NAME_RE=/^[0-9a-f-]+\.pv96$/i;
function createDriveSync({accessToken,fetchImpl=fetch,expiresAt=null,onTokenExpired=null}={}){
  if(!accessToken)throw new Error('Google Drive access token required');
  const headers={Authorization:`Bearer ${accessToken}`};
  let expiryNotified=false;
  function expired(){
    const e=new Error('Google Drive token expired. Reconnect Google Drive.');
    e.code='TOKEN_EXPIRED';
    if(onTokenExpired&&!expiryNotified){expiryNotified=true;onTokenExpired()}
    return e;
  }
  async function checked(res){
    if(res.status===401)throw expired();
    if(!res.ok)throw new Error(`Google Drive request failed: ${res.status}`);
    return res;
  }
  function assertName(driveName){
    if(!NAME_RE.test(driveName))throw new Error('Only random-name .pv96 encrypted blobs can upload');
  }
  async function uploadBlob(driveName,blob){
    assertName(driveName);
    if(expiresAt&&Date.now()>=expiresAt)throw expired();
    const boundary=`pv96-${crypto.randomUUID()}`;
    const metadata=JSON.stringify({name:driveName,parents:['appDataFolder'],mimeType:'application/octet-stream'});
    const body=new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,blob,`\r\n--${boundary}--`]);
    const res=await checked(await fetchImpl(`${UPLOAD}/files?uploadType=multipart&fields=id,name,size`,{method:'POST',headers:{...headers,'Content-Type':`multipart/related; boundary=${boundary}`},body}));
    return res.json();
  }
  /* Resumable upload: session survives interruption; query offset, send remaining chunks. */
  async function startResumableUpload(driveName,totalBytes){
    assertName(driveName);
    if(expiresAt&&Date.now()>=expiresAt)throw expired();
    const metadata=JSON.stringify({name:driveName,parents:['appDataFolder'],mimeType:'application/octet-stream'});
    const res=await checked(await fetchImpl(`${UPLOAD}/files?uploadType=resumable&fields=id,name,size`,{
      method:'POST',
      headers:{...headers,'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Type':'application/octet-stream','X-Upload-Content-Length':String(totalBytes)},
      body:metadata
    }));
    const sessionUrl=res.headers.get('Location');
    if(!sessionUrl)throw new Error('Google Drive did not return a resumable session');
    return sessionUrl;
  }
  async function uploadChunk(sessionUrl,chunk,start,totalBytes){
    const end=start+chunk.size-1;
    const res=await fetchImpl(sessionUrl,{method:'PUT',headers:{'Content-Range':`bytes ${start}-${end}/${totalBytes}`},body:chunk});
    if(res.status===401)throw expired();
    if(res.status===308){
      const range=res.headers.get('Range');
      const next=range?Number(range.split('-')[1])+1:start+chunk.size;
      return {done:false,nextOffset:next};
    }
    await checked(res);
    return {done:true,nextOffset:totalBytes,file:await res.json()};
  }
  async function resumeOffset(sessionUrl,totalBytes){
    const res=await fetchImpl(sessionUrl,{method:'PUT',headers:{'Content-Range':`bytes */${totalBytes}`}});
    if(res.status===401)throw expired();
    if(res.status===308){
      const range=res.headers.get('Range');
      return range?Number(range.split('-')[1])+1:0;
    }
    await checked(res);
    return totalBytes;
  }
  async function uploadBlobResumable(driveName,blob,{chunkBytes=8*1024*1024,onProgress=null}={}){
    const sessionUrl=await startResumableUpload(driveName,blob.size);
    let offset=0;
    while(offset<blob.size){
      const part=blob.slice(offset,Math.min(blob.size,offset+chunkBytes));
      const r=await uploadChunk(sessionUrl,part,offset,blob.size);
      offset=r.nextOffset;
      if(onProgress)onProgress(offset,blob.size);
      if(r.done)return r.file;
    }
    throw new Error('Resumable upload ended without a Drive file');
  }
  async function listBlobs(){
    const q=encodeURIComponent("name contains '.pv96' and trashed=false");
    const files=[];let pageToken='';
    do{
      const token=pageToken?`&pageToken=${encodeURIComponent(pageToken)}`:'';
      const res=await checked(await fetchImpl(`${API}/files?spaces=appDataFolder&q=${q}&fields=nextPageToken,files(id,name,size,modifiedTime)&pageSize=1000${token}`,{headers}));
      const page=await res.json();files.push(...(page.files||[]));pageToken=page.nextPageToken||'';
    }while(pageToken);
    return files;
  }
  async function downloadBlob(fileId){
    const res=await checked(await fetchImpl(`${API}/files/${encodeURIComponent(fileId)}?alt=media`,{headers}));
    return res.arrayBuffer();
  }
  async function deleteBlob(fileId){
    await checked(await fetchImpl(`${API}/files/${encodeURIComponent(fileId)}`,{method:'DELETE',headers}));
    return true;
  }
  return {uploadBlob,listBlobs,downloadBlob,deleteBlob,startResumableUpload,uploadChunk,resumeOffset,uploadBlobResumable};
}
const api={createDriveSync,scope:'https://www.googleapis.com/auth/drive.appdata'};
if(typeof module!=='undefined')module.exports=api;root.PV96Drive=api;
})(typeof window!=='undefined'?window:globalThis);
