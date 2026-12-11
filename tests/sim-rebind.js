const fs=require('fs'); const src=fs.readFileSync(process.argv[2],'utf8');
async function run(search){
  const self={id:999,url:'chrome-extension://x/sidepanel.html'+search};
  const replaced=[];
  global.location={search,pathname:'/sidepanel.html',replace:u=>replaced.push(u)};
  global.chrome={tabs:{getCurrent:async()=>self,get:async id=>({id}),query:async()=>[{id:948}],onRemoved:{addListener(){}}},
    storage:{onChanged:{addListener(){}},session:{get:async()=>({vivaldiPanelTabId:948})}}};
  new Function(src)();
  const r=await chrome.tabs.getCurrent();
  await new Promise(r=>setTimeout(r,20));
  console.log(search.padEnd(22),'app sees getCurrent ->',r===undefined?'undefined (side panel OK)':'tab '+r.id,'| reloads:',replaced.length);
}
(async()=>{for(const s of ['?tabId=948','?tabId=928','?mode=window','?mcpPermissionOnly=true']) await run(s);})();
