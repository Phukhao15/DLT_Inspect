"""สร้าง HTML รวมไฟล์และ ZIP ด้วย Python มาตรฐาน ไม่ต้องติดตั้งแพ็กเกจ"""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import re
import json
import csv
import hashlib

ROOT = Path(__file__).resolve().parent
html = (ROOT / 'index.html').read_text(encoding='utf-8')
css = (ROOT / 'styles.css').read_text(encoding='utf-8')
officer_css = (ROOT / 'officer-dashboard.css').read_text(encoding='utf-8')
officer_js = (ROOT / 'officer-dashboard.js').read_text(encoding='utf-8')
catalog_source = (ROOT / 'equipment-data.js').read_text(encoding='utf-8')
app = (ROOT / 'app.js').read_text(encoding='utf-8')
assets = {'styles.css': css, 'officer-dashboard.css': officer_css,
          'equipment-data.js': catalog_source, 'officer-dashboard.js': officer_js, 'app.js': app}
for name, content in assets.items():
    version = hashlib.sha256(content.encode('utf-8')).hexdigest()[:12]
    pattern = r'((?:href|src)=")' + re.escape(name) + r'(?:\?[^\"]*)?"'
    html = re.sub(pattern, lambda match: match.group(1) + name + '?v=' + version + '"', html)
(ROOT / 'index.html').write_text(html, encoding='utf-8')
for name, content in assets.items():
    if name.endswith('.css'):
        pattern = r'<link rel="stylesheet" href="' + re.escape(name) + r'(?:\?[^\"]*)?">'
        replacement = '<style>\n' + content + '\n</style>'
    else:
        pattern = r'<script src="' + re.escape(name) + r'(?:\?[^\"]*)?"></script>'
        replacement = '<script>\n' + content.replace('</script', '<\\/script') + '\n</script>'
    html = re.sub(pattern, lambda match: replacement, html)
(ROOT / 'DLT_Inspection_Portal.html').write_text(html, encoding='utf-8')
officer_html = html.replace('<body>', '<body data-entry="officer-preview">').replace('<title>DLT e-Inspection | ระบบทะเบียนสถานตรวจสภาพรถ</title>', '<title>แดชบอร์ดเจ้าหน้าที่ | DLT e-Inspection</title>')
(ROOT / 'DLT_Officer_Dashboard.html').write_text(officer_html, encoding='utf-8')
catalog = json.loads(re.search(r'const EQUIPMENT_CATALOG = ([\s\S]*);\s*$', catalog_source).group(1))
with (ROOT / 'equipment-catalog.csv').open('w', encoding='utf-8-sig', newline='') as stream:
    writer = csv.writer(stream)
    writer.writerow(['เครื่องตรวจสภาพรถ', 'ชนิด', 'แบบ', 'ที่มา/สถานะการจับคู่'])
    for row in catalog:
        writer.writerow([row['type'], row['kind'], row['model'], 'ข้อมูลเดิมในโครงการ' if row['source'] == 'project' else 'รายการเพิ่มเติมจากผู้ใช้ — รอยืนยันประเภท'])
archive = ROOT / 'DLT_Inspection_Portal.zip'
excluded_directories = {'.git', '__pycache__', 'node_modules', 'reference', 'coverage', '.tmp'}
files = [
    p for p in ROOT.rglob('*')
    if p.is_file()
    and p.suffix not in {'.zip', '.pyc'}
    and not excluded_directories.intersection(p.relative_to(ROOT).parts)
    and p.name != '.DS_Store'
    and not p.name.startswith('.env')
]
with ZipFile(archive, 'w', ZIP_DEFLATED) as z:
    for file in sorted(files):
        z.write(file, 'dlt-inspection-portal/' + str(file.relative_to(ROOT)))
print('สร้าง HTML ระบบรวม แดชบอร์ดเจ้าหน้าที่ และแพ็ก ZIP แล้ว')
