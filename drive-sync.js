(function(root){
const API='https://www.googleapis.com/drive/v3';
const UPLOAD='https://www.googleapis.com/upload/drive/v3';
function createDriveSync({accessToken,fetchImpl=fetch}={}){
  if(!accessToken)throw new Error('Google Drive access token required');
  const headers={Authorization:`Bearer ${accessToken}`};
  async function checked(res){if(!res.ok)throw new Error(`Google Drive request failed: ${res.status}`);return res}
  async function uploadBlob(driveName,blob){
    if(!/^[0-9a-f-]+\.pv96$/i.test(driveName))throw new Error('Only random-name .pv96 encrypted blobs can upload');
    const boundary=`pv96-${crypto.randomUUID()}`;
    const metadata=JSON.stringify({name:driveName,parents:['appDataFolder'],mimeType:'application/octet-stream'});
    const body=new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,blob,`\r\n--${boundary}--`]);
    const res=await checked(await fetchImpl(`${UPLOAD}/files?uploadType=multipart&fields=id,name,size`,{method:'POST',headers:{...headers,'Content-Type':`multipart/related; boundary=${boundary}`},body}));
    return res.json();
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
  return {uploadBlob,listBlobs,downloadBlob,deleteBlob};
}
const api={createDriveSync,scope:'https://www.googleapis.com/auth/drive.appdata'};
if(typeof module!=='undefined')module.exports=api;root.PV96Drive=api;
})(typeof window!=='undefined'?window:globalThis);
