/* ทดสอบตรรกะและผล HTML โดยไม่เปิดเบราว์เซอร์ ใช้ Node.js 18 ขึ้นไป */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto').webcrypto;
const root = path.join(__dirname, '..');
const checks = [];
const generated = {};
const elements = new Map();
const listeners = new Map();
function element(id) {
  if (!elements.has(id)) elements.set(id, {
    innerHTML: '', textContent: '', open: false, hidden: false,
    classList: {remove() {}, toggle() {return false;}},
    addEventListener() {}, setAttribute() {}, focus() {}, append() {}, remove() {},
    showModal() {this.open = true;}, close() {this.open = false;},
    querySelector() {return null;}, querySelectorAll() {return [];}, scrollIntoView() {}
  });
  return elements.get(id);
}
const storage = () => {const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)};};
const location = {hash:'#home',reload() {}};
const context = vm.createContext({
  console, crypto, TextEncoder, Intl, Date, JSON, Blob, URL,
  setTimeout: () => 0, clearTimeout() {},
  localStorage:storage(),sessionStorage:storage(),location,
  history:{replaceState(a,b,hash){location.hash=hash;},pushState(a,b,hash){location.hash=hash;}},
  window:{addEventListener() {},scrollTo() {},print() {}},
  document:{getElementById:element,addEventListener(type,handler) {if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(handler);},querySelector(){return null;},createElement(){return element('created');},body:{append(){}}},
  FormData:class {constructor(form){this.values=form.values;}[Symbol.iterator](){return Object.entries(this.values)[Symbol.iterator]();}},
  HTMLFormElement:class {},
});
vm.runInContext(fs.readFileSync(path.join(root,'equipment-data.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(root,'officer-dashboard.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(root,'app.js'),'utf8').replace(/boot\(\);\s*$/,''),context);
const run = code => vm.runInContext(code, context);
function check(name, fn) {return Promise.resolve().then(fn).then(()=>checks.push({name,result:'PASS'}));}
function form(values,id='') {return {values,dataset:{id},querySelector(){return null;},querySelectorAll(){return [];}};}
context.testForm = form;
async function dispatch(type,event) {for(const handler of listeners.get(type)||[])await handler(event);}
async function submitForm(id,values) {const f=form(values);f.id=id;Object.setPrototypeOf(f,context.HTMLFormElement.prototype);await dispatch('submit',{target:f,preventDefault(){}});}
async function main() {
  await run('seed()');
  await check('catalog: 12 types, 130 entries, 6 provisional mappings',()=>{
    assert.equal(run('TYPES.length'),12);assert.equal(run('EQUIPMENT_CATALOG.length'),130);assert.equal(run('EQUIPMENT_CATALOG.filter(r=>r.source===\'user-provisional\').length'),6);assert.equal(run('PROVINCES.length'),77);
  });
  await check('all catalog tuples are unique and every kind has a model',()=>{
    assert.equal(run('new Set(EQUIPMENT_CATALOG.map(r=>[r.type,r.kind,r.model].join("|"))).size'),130);
    assert.equal(run('EQUIPMENT_CATALOG.every(r=>r.type&&r.kind&&r.model)'),true);
  });
  await check('dependent dropdowns initially disabled; only matching tuples accepted',()=>{
    const html=run('equipmentForm()');assert.match(html,/id="machine-kind" required disabled/);assert.match(html,/id="machine-model" required disabled/);
    assert.throws(()=>run('checkEquipment(testForm({type:"เครื่องวัดควันดำ",kind:"MF",model:"LT OO E",serial:"ABC"}),[])'));
    assert.equal(run('checkEquipment(testForm({type:TYPES[0],kind:"MF",model:"LT OO E",serial:"ABC"}),[]).serial'),'ABC');
  });
  await check('duplicate serials and invalid calibration dates rejected',()=>{
    assert.throws(()=>run('checkEquipment(testForm({type:TYPES[0],kind:"MF",model:"LT OO E",serial:"abc"}),[{serial:"ABC"}])'));
    assert.throws(()=>run('checkEquipment(testForm({type:TYPES[0],kind:"MF",model:"LT OO E",serial:"new",calibrated:"2026-10-10",calibrationExpiry:"2026-10-01"}),[])'));
  });
  await check('hashes are salted; raw passwords excluded from persisted records',()=>{
    const raw=context.localStorage.getItem('dlt-inspection-portal-v1');assert(!raw.includes('Demo1234!'));assert.equal(run('db.accounts[0].hash.length'),64);
  });
  await check('invalid password and wrong user role rejected',async()=>{
    await assert.rejects(run('login("station@demo.local","wrong","operator")'));
    await assert.rejects(run('login("station@demo.local","Demo1234!","officer")'));
  });
  await check('unauthenticated and operator access to officer routes redirected',async()=>{
    run('location.hash="#admin";render()');assert.equal(location.hash,'#officer');
    await run('login("station@demo.local","Demo1234!","operator")');run('location.hash="#requests";render()');assert.equal(location.hash,'#dashboard');
  });
  await check('operators can access only their own applications',()=>{
    assert.equal(run('allowedApp(db.applications[0])'),true);assert.equal(run('allowedApp(db.applications[1])'),false);
  });
  await check('all public/operator views render HTML',()=>{
    for(const name of ['homeView','dashboardView','equipmentView','renewView','historyView','catalogView']){generated[name]=run(name+'()');assert.match(generated[name],/<h1>/);}
    run('session=null;draft={equipment:[],documents:[],name:"ทดสอบ",email:"test@example.com"}');
    for(let step=1;step<=4;step++){run('wizardStep='+step);generated['register-'+step]=run('registerView()');assert.match(generated['register-'+step],/ขั้นตอนที่/);}
    generated.login=run('loginView()');assert.match(generated.login,/data-action="enter-role"/);assert(!/<input|<form/.test(generated.login));
  });
  await check('HTML values are escaped to prevent injected markup',()=>{
    const html=run('reviewMarkup({name:"<script>alert(1)</script>",equipment:[]})');assert(!html.includes('<script>'));assert.match(html,/&lt;script&gt;/);
  });
  await check('draft storage excludes passwords',()=>{
    run('draft.password="Private123!";draft.confirmPassword="Private123!";saveDraft()');assert(!context.sessionStorage.getItem('dlt-registration-draft').includes('Private123!'));
  });
  await check('new registration creates station, account and pending request',async()=>{
    await run(`draft={name:'ตรอ. ทดสอบครบวงจร',license:'TEST-001',entityType:'นิติบุคคล',entityName:'บริษัท ทดสอบ จำกัด',taxId:'1234567890123',stationType:'ตรวจสภาพรถยนต์',branch:'สำนักงานใหญ่',address:'99 ถนนทดสอบ',subdistrict:'บางกะปิ',district:'ห้วยขวาง',province:'กรุงเทพมหานคร',postcode:'10310',phone:'021234567',contactPhone:'0812345678',contactName:'ผู้ทดสอบ',email:'test@example.com',password:'Test1234!',equipment:[newEquipment(TYPES[0],'MF','LT OO E','TEST-HL-01')],documents:[]};submitRegistration()`);
    assert.equal(run('currentStation().status'),'pending');assert.equal(run('myApplications(currentStation())[0].status'),'pending');assert.equal(run('currentAccount().email'),'test@example.com');assert.equal(run('!!db.stations.find(s=>s.license==="TEST-001").password'),false);assert.equal(element('modal').open,true);
  });
  await check('registration duplicate email / licence blocked',async()=>{
    run('draft={...clone(currentStation()),email:"test@example.com",password:"Test1234!",equipment:clone(currentStation().equipment),documents:[]}');
    await assert.rejects(run('submitRegistration()'));
  });
  await check('officer can request correction with a required reason',async()=>{
    await run('login("officer@demo.local","Demo1234!","officer")');
    run('globalThis.testApp=db.applications.find(a=>!a.sample)');
    assert.throws(()=>run('handleDecision(testForm({decision:"ขอแก้ไขข้อมูล",note:""},testApp.id))'));
    run('handleDecision(testForm({decision:"ขอแก้ไขข้อมูล",note:"แก้ไขเบอร์โทรศัพท์"},testApp.id))');assert.equal(run('testApp.status'),'changes');
  });
  await check('operator can correct and resubmit the same request',async()=>{
    await run('login("test@example.com","Test1234!","operator")');run('editRequest(testApp.id);draft.phone="029999999"');await run('submitRegistration()');
    assert.equal(run('testApp.status'),'pending');assert.equal(run('testApp.snapshot.phone'),'029999999');assert.equal(run('testApp.history.length'),3);
  });
  await check('officer approval writes issue/expiry dates and preserves history',async()=>{
    await run('login("officer@demo.local","Demo1234!","officer")');
    run('handleDecision(testForm({decision:"อนุมัติ",note:"ตรวจสอบแล้ว",issueDate:today(),expiry:nextYear()},testApp.id))');
    assert.equal(run('testApp.status'),'approved');assert.equal(run('db.stations.find(s=>s.id===testApp.stationId).expiry'),run('nextYear()'));assert.equal(run('testApp.history.length'),4);
    assert.throws(()=>run('handleDecision(testForm({decision:"อนุมัติ",note:"",issueDate:today(),expiry:nextYear()},testApp.id))'));
  });
  await check('renewal pending state blocks duplicates and preserves existing expiry',async()=>{
    await run('login("test@example.com","Test1234!","operator")');
    run(`globalThis.oldExpiry=currentStation().expiry;globalThis.renewApp={id:requestId(),stationId:currentStation().id,type:'renewal',status:'pending',created:new Date().toISOString(),updated:new Date().toISOString(),snapshot:clone(currentStation()),documents:[],history:[],note:'',requestedExpiry:nextYear(currentStation().expiry)};db.applications.push(renewApp);saveDB()`);
    assert.equal(run('currentStation().expiry'),run('oldExpiry'));assert.match(run('renewView()'),/คำขอเดิมให้เสร็จ/);
  });
  await check('renewal rejection preserves prior station approval and expiry',async()=>{
    await run('login("officer@demo.local","Demo1234!","officer")');run('handleDecision(testForm({decision:"ไม่อนุมัติ",note:"กรุณาตรวจสอบเอกสาร"},renewApp.id))');
    assert.equal(run('db.stations.find(s=>s.id===renewApp.stationId).status'),'approved');assert.equal(run('db.stations.find(s=>s.id===renewApp.stationId).expiry'),run('oldExpiry'));
  });
  await check('renewal invalid expiry rejected; approval extends expiry',()=>{
    run('renewApp.status="pending"');assert.throws(()=>run('handleDecision(testForm({decision:"อนุมัติ",note:"",issueDate:today(),expiry:oldExpiry},renewApp.id))'));
    run('handleDecision(testForm({decision:"อนุมัติ",note:"ต่ออายุแล้ว",issueDate:offsetDate(1,oldExpiry),expiry:nextYear(oldExpiry)},renewApp.id))');
    assert.equal(run('db.stations.find(s=>s.id===renewApp.stationId).expiry'),run('nextYear(oldExpiry)'));
  });
  await check('officer views and filtered search render; snapshots are independent',()=>{
    for(const name of ['adminView','requestsView','stationsView']){generated[name]=run(name+'()');assert.match(generated[name],/<h1>/);}
    run('requestFilters.q="TEST-001"');assert(run('filterApplications().length')>=2);run('catalogFilters.type="เครื่องทดสอบโคมไฟหน้า";catalogFilters.q="MF"');assert.equal(run('filterCatalog().length'),3);
    assert.notEqual(run('testApp.snapshot.expiry'),run('db.stations.find(s=>s.id===testApp.stationId).expiry'));
  });
  await check('document upload types and per-file limit rejected before saving',async()=>{
    await assert.rejects(run('fileStore({name:"bad.exe",type:"application/x-msdownload",size:100})'));
    await assert.rejects(run('fileStore({name:"large.pdf",type:"application/pdf",size:6*1024*1024})'));
  });
  await check('expiry calculations are stable across leap years',()=>{
    assert.equal(run('nextYear("2024-02-29")'),'2025-02-28');assert.equal(run('offsetDate(1,"2026-12-31")'),'2027-01-01');
  });
  await check('officer dashboard metrics equal underlying station and equipment data',()=>{
    run('officerFilters={province:"",period:"all",queue:"pending"}');
    assert.equal(run('officerMetrics().stations.length'),run('db.stations.length'));
    assert.equal(run('officerMetrics().equipment.length'),run('db.stations.reduce((n,s)=>n+s.equipment.length,0)'));
    assert.equal(run('officerMetrics().pending.length'),run('db.applications.filter(a=>a.status==="pending").length'));
  });
  await check('province filter applies to dashboard stations, equipment and requests',()=>{
    run('officerFilters.province="นนทบุรี"');
    assert.equal(run('officerMetrics().stations.length'),1);
    assert.equal(run('officerMetrics().applications.every(a=>a.snapshot.province==="นนทบุรี")'),true);
    assert.equal(run('officerMetrics().equipment.every(e=>e.province==="นนทบุรี")'),true);
  });
  await check('request period excludes older submissions without changing live station totals',()=>{
    run('officerFilters={province:"",period:"7",queue:"pending"};globalThis.oldApp=clone(db.applications[0]);oldApp.id="OLD-TEST";oldApp.created=offsetDate(-80)+"T03:00:00Z";db.applications.push(oldApp)');
    assert.equal(run('officerMetrics().applications.some(a=>a.id==="OLD-TEST")'),false);
    assert.equal(run('officerMetrics().stations.length'),run('db.stations.length'));
    run('officerFilters.period="90"');assert.equal(run('officerMetrics().applications.some(a=>a.id==="OLD-TEST")'),true);
  });
  await check('trend buckets count every in-scope application exactly once',()=>{
    for(const period of ['7','30','90','all']){
      run('officerFilters.period='+JSON.stringify(period));
      assert.equal(run('officerTrendBuckets(officerMetrics().applications).reduce((n,b)=>n+b.registration+b.renewal,0)'),run('officerMetrics().applications.length'));
    }
  });
  await check('expiry and calibration thresholds distinguish expired, due today and unknown',()=>{
    run(`globalThis.savedStations=clone(db.stations);db.stations=[{id:'thresholds',name:'ทดสอบ',province:'กรุงเทพมหานคร',status:'approved',expiry:today(),equipment:[{id:'o',calibrationExpiry:offsetDate(-1)},{id:'t',calibrationExpiry:today()},{id:'n',calibrationExpiry:offsetDate(30)},{id:'f',calibrationExpiry:offsetDate(31)},{id:'u',calibrationExpiry:''}]}];officerFilters.province=''`);
    assert.equal(run('officerMetrics().nearExpiry.length'),1);assert.equal(run('officerMetrics().expired.length'),0);
    assert.equal(run('officerMetrics().overdue.length'),1);assert.equal(run('officerMetrics().calibrationSoon.length'),2);assert.equal(run('officerMetrics().calibrationUnknown.length'),1);
    run('db.stations=savedStations');
  });
  await check('empty dashboard contains no NaN, Infinity or invalid percentage output',()=>{
    run('officerFilters.province="กระบี่"');
    const html=run('officerDashboardView()');assert(!/NaN|Infinity|undefined/.test(html));generated['officer-empty']=html;
    assert.equal(run('officerMetrics().applications.length'),0);
  });
  await check('dashboard queue sorts pending submissions oldest first',()=>{
    run('officerFilters={province:"",period:"all",queue:"pending"}');
    const html=run('officerQueueMarkup(officerMetrics())');
    const ordered=JSON.parse(run('JSON.stringify(officerMetrics().pending.sort((a,b)=>a.created.localeCompare(b.created)).slice(0,6).map(a=>a.id))'));
    for(let i=1;i<ordered.length;i++)assert(html.indexOf(ordered[i-1])<html.indexOf(ordered[i]));
  });
  await check('officer drill-downs show only the filtered equipment or expiry group',()=>{
    run('officerEquipmentList("all")');assert.match(element('modal-title').textContent,/เครื่องตรวจ/);assert.match(element('modal-body').innerHTML,/TEST-HL-01/);
    run('officerStationList("near")');assert.match(element('modal-title').textContent,/30 วัน/);
  });
  await check('request drill-down scope preserves province and submission start date',()=>{
    run('requestFilters={q:"",status:"",type:"",province:"นนทบุรี",since:offsetDate(-30)}');
    assert.equal(run('filterApplications().every(a=>a.snapshot.province==="นนทบุรี"&&a.created.slice(0,10)>=requestFilters.since)'),true);
    const html=run('requestsView()');assert.match(html,/ขอบเขต:/);assert.match(html,/id="request-province"/);assert.match(html,/id="request-since"/);generated['officer-scoped-requests']=html;
  });
  await check('direct officer preview selects demo officer when opened without a hash',async()=>{
    run('document.body.dataset={entry:"officer-preview"};location.hash="";session=null');await run('boot()');
    assert.equal(run('currentAccount().role'),'officer');assert.equal(location.hash,'#admin');
  });
  await check('officer dashboard has all six metric actions and safe rendered content',()=>{
    run('officerFilters={province:"",period:"30",queue:"pending"}');
    const html=run('adminView()');assert.equal((html.match(/class="officer-kpi /g)||[]).length,6);
    for(const title of ['แดชบอร์ดเจ้าหน้าที่','แนวโน้มการยื่นคำขอ','สัดส่วนสถานะคำขอ','เรื่องที่ควรติดตาม','สถานตรวจแยกตามจังหวัด','กิจกรรมล่าสุด'])assert(html.includes(title));
    assert(!/NaN|Infinity|undefined/.test(html));generated['officer-dashboard']=html;
  });
  await check('role chooser contains exactly two direct role buttons and no credential fields',()=>{
    const html=run('loginView()');assert.equal((html.match(/data-action="enter-role"/g)||[]).length,2);
    assert(!/<input|<form|login-password|login-email/.test(html));
    assert.match(html,/data-role="operator"/);assert.match(html,/data-role="officer"/);
  });
  await check('choosing either role immediately opens the corresponding workspace',()=>{
    run('enterRole("operator")');assert.equal(run('currentAccount().role'),'operator');assert.equal(location.hash,'#dashboard');
    run('enterRole("officer")');assert.equal(run('currentAccount().role'),'officer');assert.equal(location.hash,'#admin');
    assert.throws(()=>run('enterRole("unknown")'));
  });
  await check('switching back to the operator restores the latest registered station',()=>{
    run('setSession(db.accounts.find(a=>a.email==="test@example.com"));enterRole("officer");enterRole("operator")');
    assert.equal(run('currentAccount().email'),'test@example.com');
    assert.equal(run('currentStation().license'),'TEST-001');
  });
  await check('signed-in users can reopen the chooser without being redirected',()=>{
    run('location.hash="#login";render()');assert.equal(location.hash,'#login');assert.match(element('main').innerHTML,/เลือกฝั่งเข้าใช้งาน/);
    assert.match(element('nav').innerHTML,/เปลี่ยนฝั่งผู้ใช้งาน/);
    run('location.hash="";render()');assert.match(element('main').innerHTML,/เลือกฝั่งเข้าใช้งาน/);
    generated['role-selection']=run('loginView()');
  });
  await check('registration keeps asterisks but none of its four steps require fields',()=>{
    run('session=null;draft={equipment:[],documents:[]};');
    for(let step=1;step<=4;step++){
      run('wizardStep='+step);const html=run('registerView()');
      assert.equal(run('wizardStep'),step);assert(!/\srequired(?=[\s>])/.test(html));
      if(step<4)assert.match(html,/<span class="required">\*<\/span>/);
      generated['optional-register-'+step]=html;
    }
  });
  await check('optional equipment can be omitted or only partly described',()=>{
    assert.equal(run('checkEquipment(testForm({}),[],{allowIncomplete:true})'),null);
    assert.equal(run('checkEquipment(testForm({type:TYPES[0]}),[],{allowIncomplete:true}).serial'),'');
    assert.equal(run('checkEquipment(testForm({type:TYPES[0],kind:"MF"}),[],{allowIncomplete:true}).model'),'');
    assert.throws(()=>run('checkEquipment(testForm({type:TYPES[0],kind:"KOENG"}),[],{allowIncomplete:true})'));
  });
  await check('empty registration passes the actual step handlers and submits without equipment',async()=>{
    run('draft={equipment:[],documents:[]};wizardStep=1;session=null;');
    await submitForm('station-form',{name:'',license:'',stationType:'',entityType:'',entityName:'',taxId:'',branch:'',address:'',province:'',district:'',subdistrict:'',postcode:'',phone:''});
    assert.equal(run('wizardStep'),2);
    await submitForm('account-form',{contactName:'',contactPhone:'',email:'',password:'',confirmPassword:''});
    assert.equal(run('wizardStep'),3);
    element('equipment-form').values={};
    const target={dataset:{action:'wizard-review'},isConnected:false};await dispatch('click',{target:{closest(){return target;}}});
    assert.equal(run('wizardStep'),4);
    await submitForm('register-submit',{});
    assert.equal(run('currentStation().status'),'pending');assert.equal(run('currentStation().equipment.length'),0);
    assert.equal(run('currentAccount().email'),'');assert.equal(run('currentAccount().hash.length'),64);
    assert.match(run('currentStation().name'),/ยังไม่ระบุชื่อ/);assert.equal(element('modal').open,true);
  });
  await check('multiple empty registrations do not collide on missing email or licence',async()=>{
    const first=run('currentStation().id');run('draft={equipment:[],documents:[]}');await run('submitRegistration()');
    assert.notEqual(run('currentStation().id'),first);assert.equal(run('currentStation().license'),'');
    assert.equal(run('db.accounts.filter(a=>a.email==="").length'),2);
  });
  await check('partial equipment is accepted in registration while other forms keep validation',async()=>{
    run('draft={name:"สถานีข้อมูลบางส่วน",equipment:[checkEquipment(testForm({type:TYPES[0]}),[],{allowIncomplete:true})],documents:[]}');await run('submitRegistration()');
    assert.equal(run('currentStation().equipment.length'),1);assert.equal(run('currentStation().equipment[0].serial'),'');
    assert.match(run('equipmentForm("station-equipment-form")'),/\srequired/);
    assert.throws(()=>run('checkEquipment(testForm({type:TYPES[0]}),[])'));
    run('setSession(db.accounts.find(a=>a.id==="account-officer"));showRequest(db.applications.at(-1).id)');
    assert.match(element('modal-body').innerHTML,/required data-approval-field/);
  });
  const report={checks:checks.length,results:checks,limitations:['ทดสอบตรรกะใน Node.js VM และตรวจ HTML ที่สร้าง ไม่ใช่การทดสอบภาพหรือการคลิกในเบราว์เซอร์','IndexedDB และหน้าต่างพิมพ์ต้องทดสอบในเบราว์เซอร์จริง']};
  if(process.env.DLT_TEST_OUTPUT){fs.writeFileSync(path.join(process.env.DLT_TEST_OUTPUT,'results.json'),JSON.stringify(report,null,2));fs.writeFileSync(path.join(process.env.DLT_TEST_OUTPUT,'views.json'),JSON.stringify(generated));}
  console.log(JSON.stringify(report,null,2));
}
main().catch(error=>{console.error('FAIL',error);process.exitCode=1;});
