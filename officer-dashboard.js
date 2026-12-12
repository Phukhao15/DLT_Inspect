'use strict';
/* แดชบอร์ดเจ้าหน้าที่ ใช้ข้อมูลร่วมกับคำขอและทะเบียนเดิม */
let officerFilters = {province:'',period:'30',queue:'pending'};

function officerMetrics() {
  const stations = db.stations.filter(s => !officerFilters.province || s.province === officerFilters.province);
  const since = officerFilters.period === 'all' ? '' : offsetDate(1 - Number(officerFilters.period));
  const applications = db.applications.filter(a => (!officerFilters.province || a.snapshot.province === officerFilters.province) && (!since || a.created.slice(0,10) >= since));
  const equipment = stations.flatMap(s => s.equipment.map(e => ({...e,stationId:s.id,stationName:s.name,province:s.province,stationStatus:s.status})));
  const approved = stations.filter(s => s.status === 'approved' && s.expiry && s.expiry >= today());
  const nearExpiry = approved.filter(s => dayDiff(s.expiry) <= 30);
  const expired = stations.filter(s => s.status === 'approved' && s.expiry && s.expiry < today());
  const overdue = equipment.filter(e => e.calibrationExpiry && e.calibrationExpiry < today());
  const calibrationSoon = equipment.filter(e => e.calibrationExpiry && e.calibrationExpiry >= today() && dayDiff(e.calibrationExpiry) <= 30);
  const calibrationUnknown = equipment.filter(e => !e.calibrationExpiry);
  const pending = applications.filter(a => a.status === 'pending');
  const changes = applications.filter(a => a.status === 'changes');
  const counts = Object.fromEntries(['pending','approved','changes','rejected'].map(key => [key,applications.filter(a => a.status === key).length]));
  const events = applications.flatMap(a => a.history.filter(h => !since || h.date.slice(0,10) >= since).map(h => ({...h,application:a}))).sort((a,b) => b.date.localeCompare(a.date)).slice(0,5);
  return {stations,applications,equipment,approved,nearExpiry,expired,overdue,calibrationSoon,calibrationUnknown,pending,changes,counts,events,since};
}

function officerKPI(label,value,unit,ico,detail,action,data='',tone='purple') {
  return `<button type="button" class="officer-kpi ${tone}" data-action="${action}" ${data}><span class="officer-kpi-label">${label}<span class="officer-kpi-icon">${icon(ico)}</span></span><span class="officer-kpi-value">${value}<small>${unit}</small></span><span class="officer-kpi-foot">${detail}<span aria-hidden="true">↗</span></span></button>`;
}

function officerTrendBuckets(applications) {
  const oldest = applications.map(a => a.created.slice(0,10)).sort()[0] || today();
  const span = officerFilters.period === 'all' ? Math.max(7, 1-dayDiff(oldest)) : Number(officerFilters.period);
  const n = Math.min(7, span), start = offsetDate(1-span);
  return Array.from({length:n},(_,i) => {
    const from = offsetDate(Math.floor(i*span/n),start);
    const to = offsetDate(Math.floor((i+1)*span/n)-1,start);
    const apps = applications.filter(a => a.created.slice(0,10) >= from && a.created.slice(0,10) <= to);
    return {from,to,registration:apps.filter(a=>a.type==='registration').length,renewal:apps.filter(a=>a.type==='renewal').length};
  });
}

function officerTrendChart(data) {
  const buckets = officerTrendBuckets(data.applications);
  const max = Math.max(1,...buckets.flatMap(b=>[b.registration,b.renewal]));
  const label = date => new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short'}).format(new Date(date+'T12:00:00Z'));
  return `<div class="officer-chart-legend"><span><i class="registration"></i>ลงทะเบียนใหม่</span><span><i class="renewal"></i>ต่ออายุ</span><small>หน่วย: คำขอ</small></div><div class="officer-chart"><div class="officer-chart-axis"><span>${max}</span><span>${max>1?Math.floor(max/2):''}</span><span>0</span></div><div class="officer-chart-plot"><div class="officer-gridlines"><i></i><i></i><i></i></div><div class="officer-bars">${buckets.map(b => `<button type="button" class="officer-bar-group" data-action="officer-bucket" data-from="${b.from}" data-to="${b.to}" title="${thaiDate(b.from)} – ${thaiDate(b.to)}: ลงทะเบียน ${b.registration}, ต่ออายุ ${b.renewal} คำขอ" aria-label="${thaiDate(b.from)} ถึง ${thaiDate(b.to)} ลงทะเบียน ${b.registration} ต่ออายุ ${b.renewal} คำขอ"><span class="officer-bar-pair"><span class="registration" style="height:${b.registration/max*100}%" data-value="${b.registration}"></span><span class="renewal" style="height:${b.renewal/max*100}%" data-value="${b.renewal}"></span></span><span class="officer-bar-label">${label(b.from)}</span></button>`).join('')}</div></div></div><p class="officer-chart-note">เลือกแท่งกราฟเพื่อดูคำขอในช่วงนั้น · นับตามวันที่ยื่นคำขอ</p>`;
}

function officerStatusChart(data) {
  const total = data.applications.length;
  const statuses = ['pending','approved','changes','rejected'];
  let cumulative=0;
  const colors={pending:'#e4ae54',approved:'#53a68e',changes:'#8a78c2',rejected:'#d67f8d'};
  const segments=statuses.map(s=>{const from=cumulative;cumulative+=total?data.counts[s]/total*100:0;return `${colors[s]} ${from}% ${cumulative}%`;});
  return `<div class="officer-status-body"><div class="officer-donut" style="--ring:${total?'conic-gradient('+segments.join(',')+')':'#eee9f4'}" role="img" aria-label="คำขอทั้งหมด ${total} คำขอ ${statuses.map(s=>STATE_NAMES[s]+' '+data.counts[s]).join(' ')}"><div><strong>${total}</strong><span>คำขอทั้งหมด</span></div></div><div class="officer-status-legend">${statuses.map(s=>`<button type="button" data-action="officer-requests" data-status="${s}"><i style="background:${colors[s]}"></i><span>${STATE_NAMES[s]}</span><strong>${data.counts[s]}</strong><small>${total?Math.round(data.counts[s]/total*100):0}%</small></button>`).join('')}</div></div><p class="officer-chart-note">สถานะปัจจุบันของคำขอที่ยื่นในช่วงเวลาที่เลือก</p>`;
}

function officerQueueMarkup(data) {
  const apps = data.applications.filter(a=>officerFilters.queue==='all'||a.status===officerFilters.queue).sort((a,b)=>officerFilters.queue==='all'?b.created.localeCompare(a.created):a.created.localeCompare(b.created));
  return `<div class="officer-queue-tabs" role="group" aria-label="รายการคำขอบนแดชบอร์ด">${[['pending','รอพิจารณา',data.pending.length],['changes','รอแก้ไข',data.changes.length],['all','ทั้งหมด',data.applications.length]].map(([key,title,count])=>`<button class="${officerFilters.queue===key?'active':''}" type="button" data-action="officer-queue-tab" data-queue="${key}" aria-pressed="${officerFilters.queue===key}">${title}<span>${count}</span></button>`).join('')}</div><div class="table-wrap"><table class="officer-queue-table"><thead><tr><th>สถานตรวจ / เลขที่คำขอ</th><th>ประเภทคำขอ</th><th>วันที่ยื่น</th><th>สถานะ</th><th>ดำเนินการ</th></tr></thead><tbody>${apps.slice(0,6).map(a=>`<tr><td><strong>${escapeHTML(a.snapshot.name)}</strong><small>${escapeHTML(a.id)} · ${escapeHTML(a.snapshot.province)}</small></td><td><span class="officer-type ${a.type==='renewal'?'renewal':'registration'}">${a.type==='renewal'?'ต่ออายุ':'ลงทะเบียนใหม่'}</span>${a.type==='renewal'&&a.snapshot.expiry?`<small>${a.snapshot.expiry<today()?'อายุเดิมครบกำหนดแล้ว':'ครบกำหนด '+thaiDate(a.snapshot.expiry)}</small>`:''}</td><td>${thaiDate(a.created)}<small>${Math.max(0,-dayDiff(a.created.slice(0,10)))} วันที่ผ่านมา</small></td><td>${badge(a.status)}</td><td><button class="btn ${a.status==='pending'?'btn-primary':'btn-secondary'} btn-sm" data-action="request-detail" data-id="${escapeHTML(a.id)}">${a.status==='pending'?'ตรวจคำขอ':'รายละเอียด'} ${icon('arrow')}</button></td></tr>`).join('')||'<tr><td colspan="5">'+empty('ไม่มีคำขอในกลุ่มนี้','ลองเปลี่ยนสถานะ จังหวัด หรือช่วงเวลา')+'</td></tr>'}</tbody></table></div><div class="table-foot"><span>แสดง ${Math.min(6,apps.length)} จาก ${apps.length} คำขอ</span><button class="text-link" data-action="officer-requests" data-status="${officerFilters.queue==='all'?'':officerFilters.queue}">ดูรายการทั้งหมด ${icon('arrow')}</button></div>`;
}

function officerDashboardView() {
  const d = officerMetrics();
  const provinces = Object.entries(d.stations.reduce((acc,s)=>{acc[s.province]=(acc[s.province]||0)+1;return acc;},{})).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'th')).slice(0,5);
  const totalAlerts = d.nearExpiry.length + d.expired.length + d.overdue.length + d.calibrationSoon.length;
  return heading('แดชบอร์ดเจ้าหน้าที่','ภาพรวมสถานตรวจ เครื่องตรวจ และคำขอที่ต้องดำเนินการ','กรมการขนส่งทางบก',`<div class="button-row"><button class="btn btn-secondary" data-action="officer-export">${icon('download')} ส่งออกสรุป</button><button class="btn btn-primary" data-action="officer-requests" data-status="pending">${icon('file')} พิจารณาคำขอ</button></div>`)+
  `<section class="officer-welcome"><div><span class="officer-welcome-label"><i></i> ศูนย์ติดตามสถานตรวจสภาพรถเอกชน</span><h2>ข้อมูลพร้อม เพื่อการกำกับดูแลที่ทั่วถึง</h2><p>ติดตามคำขอ รอบอายุสถานตรวจ และการสอบเทียบเครื่องตรวจจากภาพรวมเดียว</p></div><div class="officer-today">${icon('calendar')}<div><small>ข้อมูล ณ วันที่</small><strong>${thaiDate(today())}</strong></div></div></section>
  <div class="officer-filter-bar"><div class="officer-filter-title">${icon('search')}<span>ขอบเขตข้อมูล</span></div><label><span>จังหวัด</span><select id="officer-province">${optionList(PROVINCES,officerFilters.province,'ทุกจังหวัด')}</select></label><label><span>ช่วงวันที่ยื่นคำขอ</span><select id="officer-period">${[['7','7 วันล่าสุด'],['30','30 วันล่าสุด'],['90','90 วันล่าสุด'],['all','ทั้งหมด']].map(([value,label])=>`<option value="${value}" ${officerFilters.period===value?'selected':''}>${label}</option>`).join('')}</select></label><button class="text-link" data-action="officer-reset">ล้างตัวกรอง</button><span class="officer-data-badge">ข้อมูลสาธิต / ข้อมูลในเบราว์เซอร์นี้</span></div>
  <div class="officer-metrics">${officerKPI('สถานตรวจทั้งหมด',d.stations.length,'แห่ง','building',`อนุมัติและยังไม่หมดอายุ ${d.approved.length} แห่ง`,'officer-stations','data-group="all"')}${officerKPI('เครื่องตรวจที่บันทึก',d.equipment.length,'เครื่อง','equipment',`${new Set(d.equipment.map(e=>e.type).filter(Boolean)).size} ประเภทในสถานีที่เลือก`,'officer-equipment','data-group="all"','blue')}${officerKPI('คำขอรอพิจารณา',d.pending.length,'คำขอ','clock','ตรวจสอบและบันทึกผลพิจารณา','officer-requests','data-status="pending"','amber')}${officerKPI('สถานตรวจใกล้หมดอายุ',d.nearExpiry.length,'แห่ง','calendar','ครบกำหนดภายใน 30 วัน','officer-stations','data-group="near"','orange')}${officerKPI('เกินกำหนดสอบเทียบ',d.overdue.length,'เครื่อง','equipment','ตรวจสอบวันครบกำหนดล่าสุด','officer-equipment','data-group="overdue"','rose')}${officerKPI('คำขอรอแก้ไข',d.changes.length,'คำขอ','file','ติดตามข้อมูลจากผู้ประกอบการ','officer-requests','data-status="changes"','teal')}</div>
  <p class="officer-scope-note">ช่วงวันที่ใช้กับคำขอและกิจกรรม ส่วนสถานตรวจและเครื่องตรวจแสดงสถานะปัจจุบันตามจังหวัดที่เลือก</p>
  <div class="officer-chart-grid"><section class="card"><div class="card-header"><div><h2>แนวโน้มการยื่นคำขอ</h2><p>ลงทะเบียนใหม่และต่ออายุ ตามช่วงเวลาที่เลือก</p></div><span class="catalog-count">${d.applications.length} คำขอ</span></div><div class="officer-chart-pad">${officerTrendChart(d)}</div></section><section class="card"><div class="card-header"><div><h2>สัดส่วนสถานะคำขอ</h2><p>เลือกสถานะเพื่อเปิดรายการที่เกี่ยวข้อง</p></div>${icon('list')}</div>${officerStatusChart(d)}</section></div>
  <div class="officer-work-grid"><section class="card officer-queue"><div class="card-header"><div><h2>รายการคำขอที่ต้องดำเนินการ</h2><p>คำขอรอพิจารณาเรียงจากวันที่ยื่นก่อน</p></div><span class="officer-pending-count">${d.pending.length} รอพิจารณา</span></div>${officerQueueMarkup(d)}</section><aside class="card officer-alert-card"><div class="card-header"><div><h2>เรื่องที่ควรติดตาม</h2><p>ตรวจสอบกำหนดอายุและเครื่องตรวจ</p></div><span class="catalog-count">${totalAlerts}</span></div><div class="officer-alert-list">${[['near','calendar','สถานตรวจใกล้หมดอายุ','ภายใน 30 วัน',d.nearExpiry.length,'แห่ง'],['expired','clock','สถานตรวจหมดอายุแล้ว','ตามรอบอายุที่บันทึก',d.expired.length,'แห่ง'],['overdue','equipment','เครื่องเกินกำหนดสอบเทียบ','ตามวันครบกำหนดที่บันทึก',d.overdue.length,'เครื่อง'],['calibration-soon','calendar','เครื่องใกล้ครบกำหนดสอบเทียบ','ภายใน 30 วัน',d.calibrationSoon.length,'เครื่อง']].map(([key,ico,title,sub,count,unit])=>`<button data-action="${key==='near'||key==='expired'?'officer-stations':'officer-equipment'}" data-group="${key}" class="officer-alert ${key}"><span class="officer-alert-icon">${icon(ico)}</span><span><strong>${title}</strong><small>${sub}</small></span><b>${count}<small>${unit}</small></b><span class="officer-alert-arrow">›</span></button>`).join('')}</div>${d.calibrationUnknown.length?`<button class="officer-missing-data" data-action="officer-equipment" data-group="unknown">${icon('info')} ${d.calibrationUnknown.length} เครื่อง ยังไม่ระบุวันสอบเทียบ ↗</button>`:''}<p class="officer-alert-foot">สถานตรวจและเครื่องอาจปรากฏในหลายกลุ่มติดตาม</p></aside></div>
  <div class="officer-bottom-grid"><section class="card"><div class="card-header"><div><h2>สถานตรวจแยกตามจังหวัด</h2><p>5 จังหวัดแรก ตามจำนวนสถานตรวจที่บันทึก</p></div><button class="text-link" data-action="officer-stations" data-group="all">ดูทะเบียน ↗</button></div><div class="officer-provinces">${provinces.map(([province,count],i)=>`<button data-action="officer-province-stations" data-province="${escapeHTML(province)}"><span class="officer-rank">${i+1}</span><span class="officer-province-name">${escapeHTML(province)}<i><b style="width:${count/Math.max(1,...provinces.map(p=>p[1]))*100}%"></b></i></span><strong>${count}<small>แห่ง</small></strong></button>`).join('')||empty('ยังไม่มีสถานตรวจในขอบเขตนี้')}</div></section><section class="card"><div class="card-header"><div><h2>กิจกรรมล่าสุด</h2><p>การยื่นคำขอและผลพิจารณาที่บันทึกไว้</p></div>${icon('clock')}</div><div class="officer-activity">${d.events.map(e=>`<button data-action="request-detail" data-id="${escapeHTML(e.application.id)}"><span class="officer-activity-dot"></span><span><strong>${escapeHTML(e.text)}</strong><span>${escapeHTML(e.application.snapshot.name)} · ${escapeHTML(e.application.id)}</span><small>${thaiDate(e.date,true)} · ${escapeHTML(e.actor)}</small></span><span class="officer-activity-arrow">↗</span></button>`).join('')||empty('ยังไม่มีกิจกรรมในช่วงที่เลือก')}</div></section></div>`;
}

function officerRequestList(title,apps) {showModal(title,applicationTable(apps,true));}
function officerStationList(group='all',province=officerFilters.province) {
  const d=officerMetrics();
  const list=group==='near'?d.nearExpiry:group==='expired'?d.expired:db.stations.filter(s=>!province||s.province===province);
  if(group==='all'){stationFilters={q:'',province,status:''};history.pushState(null,'','#stations');render();return;}
  showModal(group==='near'?'สถานตรวจใกล้หมดอายุภายใน 30 วัน':'สถานตรวจหมดอายุแล้ว',`<div class="notice mb">${icon('calendar')}<span>${province?escapeHTML(province):'ทุกจังหวัด'} · ${list.length} แห่ง · สถานะปัจจุบัน</span></div><div class="table-wrap"><table><thead><tr><th>สถานตรวจ</th><th>จังหวัด</th><th>วันหมดอายุ</th><th>ดำเนินการ</th></tr></thead><tbody>${list.map(s=>`<tr><td><strong>${escapeHTML(s.name)}</strong><small>${escapeHTML(s.license)}</small></td><td>${escapeHTML(s.province)}</td><td>${thaiDate(s.expiry)}<small>${dayDiff(s.expiry)<0?'เกินกำหนด '+(-dayDiff(s.expiry))+' วัน':'คงเหลือ '+dayDiff(s.expiry)+' วัน'}</small></td><td><button class="text-link" data-action="station-detail" data-id="${escapeHTML(s.id)}">ดูทะเบียน ↗</button></td></tr>`).join('')||'<tr><td colspan="4">'+empty('ไม่มีรายการในกลุ่มนี้')+'</td></tr>'}</tbody></table></div>`);
}
function officerEquipmentList(group='all') {
  const d=officerMetrics();
  const list=group==='overdue'?d.overdue:group==='calibration-soon'?d.calibrationSoon:group==='unknown'?d.calibrationUnknown:d.equipment;
  const titles={all:'เครื่องตรวจของสถานตรวจ',overdue:'เครื่องเกินกำหนดสอบเทียบ','calibration-soon':'เครื่องใกล้ครบกำหนดสอบเทียบ',unknown:'เครื่องที่ยังไม่ระบุวันครบกำหนดสอบเทียบ'};
  showModal(titles[group]||titles.all,`<div class="notice mb">${icon('equipment')}<span>${officerFilters.province?escapeHTML(officerFilters.province):'ทุกจังหวัด'} · ${list.length} เครื่อง · สถานะปัจจุบัน</span></div><div class="table-wrap"><table><thead><tr><th>เครื่องตรวจ / หมายเลข</th><th>ชนิด / แบบ</th><th>สถานตรวจ</th><th>ครบกำหนดสอบเทียบ</th></tr></thead><tbody>${list.map(e=>`<tr><td class="table-type"><strong>${escapeHTML(e.type)}</strong><small>S/N: ${escapeHTML(e.serial)}</small></td><td><strong>${escapeHTML(e.kind)}</strong><small>${escapeHTML(e.model)}</small></td><td><button class="text-link" data-action="station-detail" data-id="${escapeHTML(e.stationId)}">${escapeHTML(e.stationName)} ↗</button><small>${escapeHTML(e.province)}</small></td><td>${thaiDate(e.calibrationExpiry)}${e.calibrationExpiry&&e.calibrationExpiry<today()?'<small style="color:var(--red)">เกินกำหนดแล้ว</small>':''}</td></tr>`).join('')||'<tr><td colspan="4">'+empty('ไม่มีเครื่องในกลุ่มนี้')+'</td></tr>'}</tbody></table></div>`);
}

document.addEventListener('change',event=>{
  if(['request-province','request-since'].includes(event.target.id)&&currentAccount()?.role==='officer'){
    requestFilters[event.target.id==='request-province'?'province':'since']=event.target.value;render();return;
  }
  if(!['officer-province','officer-period'].includes(event.target.id))return;
  if(currentAccount()?.role!=='officer')return;
  officerFilters[event.target.id==='officer-province'?'province':'period']=event.target.value;
  const focusId=event.target.id;render();$(focusId)?.focus({preventScroll:true});
});
document.addEventListener('click',event=>{
  const target=event.target.closest('[data-action]');
  if(!target||!target.dataset.action.startsWith('officer-'))return;
  try{
    if(currentAccount()?.role!=='officer')throw Error('เฉพาะบัญชีเจ้าหน้าที่');
    const action=target.dataset.action,d=officerMetrics();
    if(action==='officer-reset'){officerFilters={province:'',period:'30',queue:'pending'};render();}
    if(action==='officer-clear-request-scope'){requestFilters.province='';requestFilters.since='';render();}
    if(action==='officer-queue-tab'){officerFilters.queue=target.dataset.queue;const scroll=window.scrollY;render();window.scrollTo({top:scroll,behavior:'instant'});}
    if(action==='officer-requests'){requestFilters={q:'',province:officerFilters.province,status:target.dataset.status||'',type:'',since:d.since};history.pushState(null,'','#requests');render();}
    if(action==='officer-stations')officerStationList(target.dataset.group||'all');
    if(action==='officer-province-stations')officerStationList('all',target.dataset.province);
    if(action==='officer-equipment')officerEquipmentList(target.dataset.group||'all');
    if(action==='officer-bucket'){const apps=d.applications.filter(a=>a.created.slice(0,10)>=target.dataset.from&&a.created.slice(0,10)<=target.dataset.to);officerRequestList('คำขอ '+thaiDate(target.dataset.from)+' – '+thaiDate(target.dataset.to),apps);}
    if(action==='officer-export')exportCSV('DLT_Officer_Dashboard_'+today()+'.csv',['ตัวชี้วัด','จำนวน','หน่วย','จังหวัด','ช่วงวันที่ยื่นคำขอ'],[['สถานตรวจทั้งหมด',d.stations.length,'แห่ง'],['อนุมัติและยังไม่หมดอายุ',d.approved.length,'แห่ง'],['เครื่องตรวจที่บันทึก',d.equipment.length,'เครื่อง'],['คำขอรอพิจารณา',d.pending.length,'คำขอ'],['สถานตรวจใกล้หมดอายุ 30 วัน',d.nearExpiry.length,'แห่ง'],['สถานตรวจหมดอายุแล้ว',d.expired.length,'แห่ง'],['เครื่องเกินกำหนดสอบเทียบ',d.overdue.length,'เครื่อง'],['เครื่องใกล้ครบกำหนดสอบเทียบ 30 วัน',d.calibrationSoon.length,'เครื่อง'],['เครื่องยังไม่ระบุวันครบกำหนดสอบเทียบ',d.calibrationUnknown.length,'เครื่อง'],['คำขอรอแก้ไข',d.changes.length,'คำขอ']].map(row=>[...row,officerFilters.province||'ทุกจังหวัด',d.since?d.since+' ถึง '+today():'ทั้งหมด']));
  }catch(e){toast(e.message,true);}
});
