import { translations } from './translations.mjs';

const editorLabels = {
  ar: 'إضافة ملف|حجم خط المحرر|صغير|متوسط|كبير|إضافة وسوم',
  bn: 'ফাইল যোগ করুন|সম্পাদকের লেখার আকার|ছোট|মাঝারি|বড়|ট্যাগ যোগ করুন',
  de: 'Datei hinzufügen|Schriftgröße im Editor|Klein|Mittel|Groß|Schlagwörter hinzufügen',
  es: 'Añadir archivo|Tamaño de texto del editor|Pequeño|Mediano|Grande|Añadir etiquetas',
  fa: 'افزودن فایل|اندازه متن ویرایشگر|کوچک|متوسط|بزرگ|افزودن برچسب',
  fr: 'Ajouter un fichier|Taille du texte dans l’éditeur|Petit|Moyen|Grand|Ajouter des étiquettes',
  he: 'הוספת קובץ|גודל הטקסט בעורך|קטן|בינוני|גדול|הוספת תגיות',
  hi: 'फ़ाइल जोड़ें|संपादक में पाठ का आकार|छोटा|मध्यम|बड़ा|टैग जोड़ें',
  id: 'Tambah file|Ukuran teks editor|Kecil|Sedang|Besar|Tambah tag',
  it: 'Aggiungi file|Dimensione del testo nell’editor|Piccola|Media|Grande|Aggiungi tag',
  ja: 'ファイルを追加|編集画面の文字サイズ|小|中|大|タグを追加',
  nl: 'Bestand toevoegen|Tekstgrootte in editor|Klein|Middel|Groot|Labels toevoegen',
  pl: 'Dodaj plik|Rozmiar tekstu w edytorze|Mały|Średni|Duży|Dodaj tagi',
  'pt-BR': 'Adicionar arquivo|Tamanho do texto no editor|Pequeno|Médio|Grande|Adicionar etiquetas',
  ru: 'Добавить файл|Размер текста в редакторе|Маленький|Средний|Большой|Добавить метки',
  th: 'เพิ่มไฟล์|ขนาดข้อความในตัวแก้ไข|เล็ก|กลาง|ใหญ่|เพิ่มแท็ก',
  tr: 'Dosya ekle|Düzenleyici yazı boyutu|Küçük|Orta|Büyük|Etiket ekle',
  uk: 'Додати файл|Розмір тексту в редакторі|Малий|Середній|Великий|Додати мітки',
  vi: 'Thêm tệp|Cỡ chữ trong trình chỉnh sửa|Nhỏ|Vừa|Lớn|Thêm thẻ',
  'zh-Hans': '添加文件|编辑器字号|小|中|大|添加标签',
  'zh-Hant': '新增檔案|編輯器字級|小|中|大|新增標籤',
};
for (const [locale, value] of Object.entries(editorLabels)) {
  const [addFile, editorSize, sizeSmall, sizeMedium, sizeLarge, emptyTags] = value.split('|');
  Object.assign(translations[locale], {addFile, editorSize, sizeSmall, sizeMedium, sizeLarge, emptyTags});
}

const transferLabels = {
  ar: 'استيراد / تصدير|تصدير الملاحظات المحددة|تصدير كل الملاحظات|تم تحديد {n}|مسح التحديد',
  bn: 'আমদানি / রপ্তানি|নির্বাচিত নোট রপ্তানি|সব নোট রপ্তানি|{n}টি নির্বাচিত|নির্বাচন বাতিল',
  de: 'Import / Export|Ausgewählte Notizen exportieren|Alle Notizen exportieren|{n} ausgewählt|Auswahl aufheben',
  es: 'Importar / Exportar|Exportar notas seleccionadas|Exportar todas las notas|{n} seleccionadas|Borrar selección',
  fa: 'درون‌ریزی / برون‌ریزی|برون‌ریزی یادداشت‌های انتخابی|برون‌ریزی همه یادداشت‌ها|{n} انتخاب‌شده|لغو انتخاب',
  fr: 'Importer / Exporter|Exporter les notes sélectionnées|Exporter toutes les notes|{n} sélectionnées|Effacer la sélection',
  he: 'ייבוא / ייצוא|ייצוא הערות שנבחרו|ייצוא כל ההערות|{n} נבחרו|ניקוי הבחירה',
  hi: 'आयात / निर्यात|चुने हुए नोट निर्यात करें|सभी नोट निर्यात करें|{n} चुने गए|चयन हटाएँ',
  id: 'Impor / Ekspor|Ekspor catatan terpilih|Ekspor semua catatan|{n} dipilih|Hapus pilihan',
  it: 'Importa / Esporta|Esporta note selezionate|Esporta tutte le note|{n} selezionate|Deseleziona tutto',
  ja: 'インポート / エクスポート|選択したノートをエクスポート|すべてのノートをエクスポート|{n}件選択中|選択を解除',
  nl: 'Importeren / Exporteren|Geselecteerde notities exporteren|Alle notities exporteren|{n} geselecteerd|Selectie wissen',
  pl: 'Import / Eksport|Eksportuj wybrane notatki|Eksportuj wszystkie notatki|Wybrano: {n}|Wyczyść wybór',
  'pt-BR': 'Importar / Exportar|Exportar notas selecionadas|Exportar todas as notas|{n} selecionadas|Limpar seleção',
  ru: 'Импорт / Экспорт|Экспорт выбранных заметок|Экспорт всех заметок|Выбрано: {n}|Снять выделение',
  th: 'นำเข้า / ส่งออก|ส่งออกโน้ตที่เลือก|ส่งออกโน้ตทั้งหมด|เลือกแล้ว {n} รายการ|ล้างการเลือก',
  tr: 'İçe aktar / Dışa aktar|Seçili notları dışa aktar|Tüm notları dışa aktar|{n} not seçildi|Seçimi temizle',
  uk: 'Імпорт / Експорт|Експортувати вибрані нотатки|Експортувати всі нотатки|Вибрано: {n}|Скасувати вибір',
  vi: 'Nhập / Xuất|Xuất ghi chú đã chọn|Xuất tất cả ghi chú|Đã chọn {n}|Bỏ chọn',
  'zh-Hans': '导入 / 导出|导出选中的笔记|导出所有笔记|已选择 {n} 项|取消选择',
  'zh-Hant': '匯入 / 匯出|匯出選取的筆記|匯出所有筆記|已選取 {n} 項|取消選取',
};
for (const [locale, value] of Object.entries(transferLabels)) {
  const labels = value.split('|');
  if (labels.length !== 5) throw new Error('Invalid transfer labels for ' + locale);
  const [transfer, exportSelected, exportAll, selectedCount, clearSelection] = labels;
  Object.assign(translations[locale], {transfer, exportSelected, exportAll, selectedCount, clearSelection});
}

const workspaceLabels = {
  ar: 'استيراد ملاحظة موجودة|موضع التمرير في الملاحظة',
  bn: 'পুরোনো নোট আমদানি করুন|নোটের স্ক্রল অবস্থান',
  de: 'Vorhandene Notiz importieren|Scrollposition der Notiz',
  es: 'Importar nota existente|Posición de desplazamiento de la nota',
  fa: 'درون‌ریزی یادداشت موجود|موقعیت پیمایش یادداشت',
  fr: 'Importer une note existante|Position de défilement de la note',
  he: 'ייבוא הערה קיימת|מיקום הגלילה בהערה',
  hi: 'मौजूदा नोट आयात करें|नोट की स्क्रॉल स्थिति',
  id: 'Impor catatan yang ada|Posisi gulir catatan',
  it: 'Importa nota esistente|Posizione di scorrimento della nota',
  ja: '既存のノートをインポート|ノートのスクロール位置',
  nl: 'Bestaande notitie importeren|Scrollpositie van de notitie',
  pl: 'Importuj istniejącą notatkę|Pozycja przewijania notatki',
  'pt-BR': 'Importar nota existente|Posição de rolagem da nota',
  ru: 'Импортировать существующую заметку|Положение прокрутки заметки',
  th: 'นำเข้าโน้ตที่มีอยู่|ตำแหน่งการเลื่อนโน้ต',
  tr: 'Mevcut notu içe aktar|Notun kaydırma konumu',
  uk: 'Імпортувати наявну нотатку|Позиція прокручування нотатки',
  vi: 'Nhập ghi chú có sẵn|Vị trí cuộn ghi chú',
  'zh-Hans': '导入已有笔记|笔记滚动位置',
  'zh-Hant': '匯入現有筆記|筆記捲動位置',
};
for (const [locale, value] of Object.entries(workspaceLabels)) {
  const [importExisting, scrollNote] = value.split('|');
  Object.assign(translations[locale], {importExisting, scrollNote});
}

export const strings = {
  ...translations,
  ko: {
    textStyles: '글자 서식', paragraphTools: '문단과 목록', customColor: '사용자 지정 색',
    colorGray: '회색', colorTeal: '청록', colorBrown: '갈색', colorOrange: '주황', colorGold: '금색', colorPink: '분홍', colorIndigo: '남색',
    taskType:'유형', taskDetails:'상세 내용', gridTable:'일반 표', addRow:'행 추가', removeRow:'행 삭제', addColumn:'열 추가', removeColumn:'마지막 열 삭제', removeTable:'표 삭제', columnLabel:'열 {n}', cellLabel:'셀 {n}',
    highlightColor:'형광펜 색상', insertMenu:'삽입', tableFormat:'표 편집', insertImage:'이미지 삽입', otherImportFiles:'그 외 가져오기 파일',
    paragraphStyle:'문단', normalText:'본문', moreFormat:'추가 서식', alignLeft:'왼쪽 정렬', alignCenter:'가운데 정렬', alignRight:'오른쪽 정렬', alignJustify:'양쪽 정렬', indent:'들여쓰기', outdent:'내어쓰기', checklist:'체크리스트', richTable:'서식 표', mergeCell:'오른쪽 셀과 병합', splitCell:'셀 가로 분할', cellWidth:'열 너비', fontFamily:'글꼴', fontScale:'글자 크기', highlight:'형광펜', insertLink:'링크 삽입·수정', linkAddress:'웹 주소를 입력하세요. 주소를 지우면 기존 링크가 해제됩니다.', invalidLink:'올바른 HTTP 또는 HTTPS 주소를 입력하세요.', selectRichCell:'먼저 서식 표의 셀을 선택하세요.', columnWidthPrompt:'열 너비를 픽셀로 입력하세요 (10–999).', imageSize:'이미지 크기', imageWidthPrompt:'너비를 퍼센트로 입력하세요 (1–100).', imageCaption:'이미지 캡션',
    underline:'밑줄', textColor:'글자색', clearFormat:'서식 지우기', colorInk:'기본 잉크', colorBlue:'파랑', colorGreen:'초록', colorRed:'빨강', colorPurple:'보라',
    strike: '취소선', numbered: '번호 목록', codeBlock: '코드 블록', divider: '구분선',
    todo: '투두 목록', taskDone: '완료', task: '할 일', addTask: '할 일 추가', removeTask: '할 일 제거', createdDate: '만든 날',
    home: '모든 노트 기본 화면으로', exportFormat: '파일 형식', formatZip: 'Plain Notes 백업 (.zip)', formatText: '일반 텍스트 (.txt)', downloadExport: '다운로드',
    exportBackupHelp: '노트, 첨부파일, 노트의 속성을 보존합니다. 전체 내보내기에서는 휴지통 노트와 빈 폴더를 제외합니다.',
    deleteForever: '영구 삭제', menuTrash: "휴지통으로 이동", menuFavorite: "즐겨찾기에 추가", menuUnfavorite: "즐겨찾기에서 빼기", menuFolder: "폴더로 이동…", menuTag: "태그 추가…", askFolder: "노트 {n}개를 옮길 폴더", askTag: "노트 {n}개에 추가할 태그", menuApply: "적용", confirmDeleteForeverMany: "노트 {n}개를 영구 삭제할까요? Google Drive 동기화를 쓰면 다른 기기에서도 지워지고, Drive에서는 휴지통으로 가서 30일 동안 복원할 수 있습니다. 동기화를 쓰지 않으면 되돌릴 수 없습니다.", confirmDeleteForever: '이 노트를 영구 삭제할까요? Google Drive 동기화를 쓰면 다른 기기에서도 지워지고, Drive에서는 휴지통으로 옮겨져 30일 동안 복원할 수 있습니다. 동기화를 쓰지 않으면 되돌릴 수 없습니다.', deletedForever: '노트를 영구 삭제했습니다.', trashRetention: '휴지통에서 30일 뒤 자동 삭제',
    emptyTrash: '휴지통 비우기', confirmEmptyTrash: '휴지통의 노트 {n}개를 모두 영구 삭제할까요? 검색 결과에 표시되지 않은 노트도 포함됩니다. Google Drive 동기화를 쓰면 다른 기기에서도 지워지고, Drive에서는 휴지통에 30일 동안 남습니다. 동기화를 쓰지 않으면 되돌릴 수 없습니다.', trashEmptied: '휴지통을 비웠습니다.', trashRemaining: '삭제하지 못한 노트 {n}개가 휴지통에 남아 있습니다.',
    exportPortableHelp: '노트가 여러 개이거나 첨부파일이 있으면 선택한 형식의 파일을 ZIP으로 묶습니다.',
    preparingExport: '내보내기 파일을 준비하는 중…', downloaded: '내보내기 파일을 다운로드했습니다.',
    importExisting: '기존 노트 가져오기', scrollNote: '노트 스크롤 위치', mobileMenu: '메뉴', draftRecovered: '이 브라우저에서 저장 대기 중이던 편집을 복구했습니다.',
    connectCloud:'Google Drive 동기화', deviceOnly:'이 기기에서만 사용', cloudWelcome:'Plain Notes 계정은 필요 없습니다. 노트는 이 컴퓨터에 저장됩니다. 휴대폰이나 다른 컴퓨터에서도 같은 노트를 쓰려면 내 Google Drive를 연결하세요.', 
    reviewCapture:'가져올 텍스트 확인', captureTitle:'노트 제목', captureSource:'원본 주소', captureText:'선택한 텍스트', captureShortened:'선택 내용 중 처음 100,000자만 가져왔습니다.', saveCapture:'새 노트로 저장',
    
    backToNotes: '노트로 돌아가기',
    welcomeStorage: '노트를 어디에 저장할까요?',
    
    
    driveFolderHelp: '내 Google Drive를 연결하면 다른 기기에서도 같은 노트를 쓸 수 있습니다. 노트는 Drive의 "Plain Notes" 폴더에 보관되고, Plain Notes는 그 폴더 외에는 볼 수 없습니다. 연결 후에는 동기화가 저절로 진행됩니다.',
    driveHelpFolder: '노트는 내 Google Drive의 "Plain Notes" 폴더에 보관됩니다.',
    driveHelpPrivacy: 'Plain Notes는 그 폴더만 볼 수 있고, Drive의 다른 파일은 볼 수 없습니다.',
    driveHelpAuto: '동기화는 저절로 됩니다. 편집하면 몇 초 안에, 앱이 열려 있는 동안은 사용 중이면 1분마다, 가만히 있으면 5분마다 확인합니다.',
    driveHelpOffline: '각 기기에 모든 노트가 있어 오프라인에서도 쓸 수 있습니다. 같은 노트를 두 곳에서 고치면 두 버전 모두 남습니다.',
    
    driveConnect: 'Google Drive 연결', driveManage: '동기화 관리', driveSyncNow: '지금 동기화', driveDisconnect: '연결 해제',
    
    driveDeleteSynced: "Drive 사본 삭제", driveDeleteHeading: "Google Drive의 사본을 삭제할까요?", driveDeleteWhat: '내 Google Drive의 "Plain Notes" 폴더를 영구 삭제합니다. 기기들이 서로 노트를 주고받는 데 쓰는 사본입니다. Drive 휴지통에도 남지 않습니다.', driveDeleteHere: '이 기기에 저장된 노트는 지워지지 않고 그대로 남습니다. 이 기기의 동기화는 해제됩니다.', driveDeleteOthers: '다른 기기에 이미 있는 노트도 남지만, 그 기기들은 동기화가 멈춥니다. 다시 연결하면 그 기기의 노트로 새 폴더가 만들어집니다.', driveDeleteFinal: 'Drive의 사본은 되돌릴 수 없습니다. 필요하면 먼저 [내보내기… → 모든 노트]로 백업하세요.', driveDeleteConfirm: '삭제', driveDeleting: "Google Drive에서 동기화된 노트를 삭제하는 중… 몇 분 걸릴 수 있으니 이 창을 닫지 마세요.", driveDeletingDownload: "먼저 Google Drive에만 있는 첨부 파일을 내려받는 중… {n}. 이 창을 닫지 마세요.", driveDeletingFiles: "Google Drive에서 삭제하는 중… 파일 {n}. 이 창을 닫지 마세요.", driveDeleted: "Google Drive의 사본을 삭제했습니다. 이 기기의 노트는 그대로 있습니다.", driveDeletedKept: "Plain Notes가 Google Drive에 저장한 동기화 노트를 삭제했습니다. 다만 \"Plain Notes\" 폴더에 Plain Notes가 만들지 않은 파일도 있어서 폴더는 Drive에 남아 있습니다. 필요 없으면 Google Drive에서 직접 지우세요. 이 기기의 노트는 그대로 있습니다.", cancel: '취소', collapseSidebar: '메뉴 접기', expandSidebar: '메뉴 펼치기', collapseList: '노트 목록 접기', expandList: '노트 목록 펼치기', syncedSuffix: 'Google Drive에 동기화됨', syncingSuffix: '동기화 중…', syncProblemSuffix: '동기화 확인 필요', sharedNote: '공유된 내용', statusLabel: '상태', welcomeNoSignIn: 'Plain Notes 로그인은 필요 없고, 노트는 어디에도 전송되지 않습니다.', welcomeFolder: '노트를 저장할 폴더 선택', folderLocationHint: '브라우저는 폴더의 이름만 보여 주고 전체 경로는 알려 주지 않습니다. 찾기 쉬운 곳을 고르세요. 예: 문서 › Plain Notes (선택 창에서 새 폴더를 만들 수 있습니다).', folderChosen: '노트를 "{name}" 폴더에 저장합니다.', syncCountNotes: "노트 {n}", syncCountFiles: "첨부 파일 {n}", folderWaitSync: "동기화 중입니다. 끝난 뒤에 폴더를 바꾸세요.", folderWorkWrite: "노트를 폴더에 저장하는 중… {n}. 이 창을 닫지 마세요.", folderWorkRelease: "첨부 파일을 이 브라우저로 다시 가져오는 중… {n}. 이 창을 닫지 마세요.", folderStopped: "폴더에 저장하기를 멈췄습니다. 노트는 다시 이 브라우저에 보관되고, 폴더의 파일은 그대로 남습니다.", storageFolder: '이 컴퓨터의 "{name}" 폴더에 일반 파일로 저장됩니다. 빠른 작동을 위해 이 브라우저에 글 내용의 작업용 사본을 두고, 첨부 파일은 폴더에만 보관합니다.', folderChoose: '이 컴퓨터의 폴더에 노트 저장', folderStop: '폴더 사용 중지', folderStopConfirm: '폴더에 노트 저장을 그만둘까요? 첨부 파일은 먼저 이 브라우저로 다시 가져오고, 폴더의 파일은 그대로 남습니다.', folderNeedsPermission: 'Plain Notes가 "{name}" 폴더에 계속 저장하려면 권한이 필요합니다.', folderAllow: '허용', folderRestoreAsk: '"{name}" 폴더에 Plain Notes가 저장한 노트 {n}개가 있습니다. Plain Notes로 다시 가져올까요?', folderRestored: '폴더에서 노트 {n}개를 다시 가져왔습니다.', folderDontEdit: 'Plain Notes가 이 폴더를 최신 상태로 유지합니다. Plain Notes 밖에서 파일을 고치거나 이름을 바꾸거나 옮긴 내용은 다시 읽어 오지 않으니, 수정은 Plain Notes에서 하세요.', browserStorageWarning: '노트가 이 기기의 브라우저 저장 공간에 저장됩니다. 브라우저의 방문 기록과 사이트 데이터를 지우거나, 기기 공간이 매우 부족하거나, Safari에서 Plain Notes를 홈 화면에 추가하지 않고 몇 주 동안 쓰지 않으면 지워질 수 있습니다. 컴퓨터에서는 노트를 저장할 폴더를 지정하거나, Google Drive 동기화를 켜면 안전한 사본이 유지됩니다.', usageFolder: '폴더에 {size}', storageProtected: '공간이 부족해도 브라우저가 이 저장 공간을 지우지 않습니다.', storageNotProtected: '공간이 부족하면 브라우저가 이 저장 공간을 지울 수 있습니다. 바로가기를 만들거나 Google Drive 동기화를 켜면 노트가 보호됩니다.', exportDriveStale: '지금 Google Drive 동기화가 최신 상태가 아닙니다(동기화 창 확인). Drive 사본에 최근 변경이 빠져 있을 수 있으니, 오늘 백업이 필요하면 지금 내보내세요.', exportNotes: '내보내기…', exportHeading: '노트 내보내기', exportWhat: '내보낼 범위', exportScopeSelected: '선택한 노트 ({n}개)', exportScopeFolder: '폴더 하나', exportScopeAll: '모든 노트', exportDriveOn: '전체 백업본은 이미 Google Drive에 있습니다. "Plain Notes" 폴더에 모든 노트와 첨부 파일이 파일로 들어 있고 자동으로 최신 상태가 유지됩니다. 다른 곳에 사본을 두거나 파일 하나로 받고 싶을 때 내보내세요.', exportDriveOff: '팁: 설정에서 Google Drive 동기화를 켜면 내 Drive에 전체 백업본이 어디서나 열 수 있는 파일로 자동 보관됩니다.', attachmentsHelp: "노트는 모든 기기에 항상 전부 저장됩니다. 다른 기기에서 넣은 첨부 파일은 열 때만 내려받으므로 큰 파일이 이 기기를 채우지 않습니다. 인터넷 없이 열려면 모두 내려받으세요(이후 새 첨부도 이 기기에 보관됩니다). 공간이 필요하면 내려받은 첨부를 지우세요. Google Drive에는 그대로 있고, 열면 다시 내려받습니다.", keepAttachments: "모든 첨부 파일 내려받기", releaseSpace: "내려받은 첨부 파일 지우기", releaseDone: '내려받은 첨부 파일 {n}개({size})를 이 기기에서 지웠습니다. Google Drive에는 그대로 있고, 열면 다시 내려받습니다.', usageDriveOnly: '{n}개는 Drive에만 있음', driveDeleteAttachments: '한 번도 열지 않은 기기의 첨부 파일은 Drive에만 있으므로, 삭제하면 그 기기에서는 사라집니다. 이 기기는 없는 첨부 파일을 먼저 내려받습니다.', disconnectStubs: 'Google Drive에만 있는 첨부 파일은 다시 연결할 때까지 이 기기에서 열 수 없습니다.', usageNotes: '노트 {n}개', usageFiles: '첨부 파일 {n}개', usageSize: '{size} 사용 중', usageFree: '이 브라우저에 약 {size} 남음', usageLow: '이 브라우저의 저장 공간이 부족합니다. Google Drive 동기화를 켜거나 백업을 내보내세요.', driveUsage: 'Google Drive: 파일 {n}개 · {size}', updateReady: 'Plain Notes 새 버전이 준비되었습니다.', updateReload: '새로고침', updateLater: '나중에', skip: '건너뛰기', emptyHelp: '생각을 적거나, 글이나 대화에서 복사한 내용을 붙여넣거나, 기존 노트를 가져오세요.', emptyStorageWeb: '로그인이 필요 없습니다. 노트는 이 기기에만 저장됩니다. 다른 기기와 동기화하려면 설정에서 Google Drive를 연결하세요.', installAdd: '앱으로 설치', installIntro: "Plain Notes를 앱으로 설치할 수 있습니다. 자체 창으로 열리고, 바탕화면(휴대폰은 홈 화면)에 아이콘이 생깁니다. 브라우저별 방법:", installWayChrome: "컴퓨터의 Chrome: 메뉴 ⋮ → [전송, 저장, 공유] → [페이지를 앱으로 설치]", installWayEdge: "Edge: 메뉴 … → [앱] → [이 사이트를 앱으로 설치]", installWayAndroid: "Android(Chrome): 메뉴 ⋮ → [홈 화면에 추가] → [설치]", installWayIos: "iPhone·iPad(Safari): 공유 버튼 → [홈 화면에 추가]", installWaySafari: "Mac의 Safari: [파일] → [Dock에 추가]", cloudWelcomeWeb: 'Plain Notes 로그인은 필요 없습니다. 지금 보이는 노트는 이 기기(이 브라우저의 저장 공간)에 저장된 것뿐이고, 어디에도 전송되지 않습니다. 다른 기기와 함께 쓰려면 내 Google Drive를 연결하세요.', storageWhereLabel: '노트 저장 위치', driveNotConnected: '꺼짐 — 노트는 이 기기에만 있습니다.', installApp: '앱처럼 사용하기', installDone: '이 기기에 앱으로 설치되어 있습니다.', driveVaultGone: "꺼짐 — 내 Google Drive의 \"Plain Notes\" 폴더가 삭제되어(다른 기기에서 또는 Drive에서) 이 기기의 동기화를 멈췄습니다. 이 기기의 노트는 그대로 있습니다. [Google Drive 연결]을 누르면 이 노트들로 Drive에 다시 채웁니다.", driveExpired: 'Google 로그인이 만료되었습니다. [Google Drive 연결]을 눌러 다시 연결하세요. 노트는 그대로 있습니다.', driveFirstSync: '연결됨. 첫 동기화 중 — 노트가 많으면 시간이 걸립니다.', driveSignInAgain: "Google은 약 1시간마다 로그인 확인을 요청합니다. [지금 동기화]를 눌러 계속하세요. 노트는 이 기기에 안전하게 있습니다.", newFolderChoice: "새 폴더…", folderActions: "폴더 메뉴: {name}", tagActions: "태그 메뉴: {name}", renameFolder: "폴더 이름 바꾸기…", renameTag: "태그 이름 바꾸기…", deleteFolderKeep: "폴더 삭제(노트는 남기기)", deleteFolderNotes: "폴더와 노트 함께 삭제", deleteTag: "모든 노트에서 태그 삭제", tagName: "태그 이름", rename: "이름 바꾸기", renameFolderMerge: "“{name}” 폴더가 이미 있습니다. 노트가 그 폴더로 합쳐집니다.", renameTagMerge: "“{name}” 태그가 이미 있습니다. 노트들이 그 태그를 함께 씁니다.", confirmDeleteFolderKeep: "“{name}” 폴더를 삭제할까요? 노트 {n}개는 폴더 없이 그대로 남습니다.", confirmDeleteFolderNotes: "“{name}” 폴더를 삭제하고 노트 {n}개를 휴지통으로 옮길까요? 30일 동안 휴지통에서 복원할 수 있습니다.", folderDeleted: "“{name}” 폴더를 삭제했습니다. 노트 {n}개는 이제 폴더가 없습니다.", folderDeletedNotes: "“{name}” 폴더를 삭제하고 노트 {n}개를 휴지통으로 옮겼습니다.", confirmDeleteTag: "모든 노트에서 “{name}” 태그를 지울까요? 노트는 그대로 남습니다.",
    driveAuto: '켜짐 · 마지막 동기화 {n}', driveProblem: '동기화 문제: {n} 잠시 뒤 자동으로 다시 시도합니다.',
    timeJustNow: '방금', timeMinutes: '{n}분 전', syncBadgeOn: '동기화됨 · {n}', syncBadgeBusy: '동기화 중…', syncBadgeProblem: '동기화 확인 필요', driveNotConfigured: '이 빌드에는 Google 연결 정보가 없습니다. docs/GOOGLE-DRIVE-SETUP.md를 참고하세요.',
    driveWaiting: '열린 Google 로그인 창에서 계정을 고르고 허용하세요. 끝나면 이 창에서 자동으로 이어집니다…', driveSyncing: '동기화 중…', driveNever: '아직 동기화하지 않았습니다.',
    driveConfirmDisconnect: '이 기기의 Google Drive 연결을 해제할까요? 이 기기의 노트는 그대로 남습니다.',
    
    
    
    
    transfer: '가져오기 / 내보내기',
    selectedCount: '{n}개 선택됨', clearSelection: '선택 해제',
    batchUpdated: '{n}개 노트에 적용했습니다.', batchSkipped: '{n}개 노트를 건너뛰었습니다.',
    createFolder: '새 폴더', folderName: '폴더 이름', create: '만들기', importedFolders: '{n}개 폴더를 가져왔습니다.',
    displayName: '표시 이름', notetakerDisplayName: '노트 작성자 표시 이름', displayNameHint: '이름 입력', personalBrand: '{name}의 노트', welcome: '안녕하세요! 이름이 무엇인가요?', continue: '계속',
    addFile: '파일 추가', editorSize: '편집기 글자 크기', emptyTags: '태그 추가',
    newNote: '새 노트', all: '모든 노트', favorites: '즐겨찾기', trash: '휴지통', folders: '폴더', tags: '태그', settings: '설정', search: '노트 검색',
    import: '가져오기', folderImport: '폴더 가져오기', empty: '새 노트에서 시작하세요', untitled: '제목 없는 노트',
    title: '제목', bold: '굵게', italic: '기울임', bullet: '목록', quote: '인용', code: '코드',
    attachments: '첨부 파일', folder: '폴더', noFolder: '미분류', bodyHint: '여기에 노트를 작성하세요…', original: '원본 대화 링크',
    storedInBrowser: '이 기기에 저장됨', saving: '저장 중…', saved: '저장됨', unsaved: '저장 대기', conflict: '외부 파일 변경 감지. 사본으로 저장하세요.', copyOnDisk: '동기화 사본 · 읽기 전용',
    keepCopy: '사본으로 저장', restored: '노트를 복원했습니다.', trashed: '휴지통으로 이동했습니다.', restore: '복원', remove: '삭제', star: '즐겨찾기 추가', unstar: '즐겨찾기 해제', pinned: '★', notPinned: '☆', unattach: '첨부 제거',
    vaultChanged: '다른 창에서 저장 폴더를 바꿨습니다. 본문을 복사한 뒤 새로고침하세요.',
    language: '언어', appearance: '모양', system: '시스템', light: '라이트', dark: '다크', close: '닫기', 
    
    
    summary: '요약', 
    noResults: '표시할 노트가 없습니다.', noFolders: '아직 폴더가 없습니다.', noTags: '노트에 태그를 추가해 보세요.', backAgainToExit: '한 번 더 누르면 Plain Notes를 닫습니다.', count: '{n}개 노트', shareFileHelp: '공유 메뉴에서 열거나, 파일 앱에 저장하거나, 다른 앱으로 보낼 수 있습니다.', shareFileOpen: '열기 또는 저장…', driveFolderWaiting: '노트 폴더에 있는 첨부 파일 {n}개를 Google Drive에 올리지 못했습니다. 지금 이 브라우저가 폴더를 읽을 권한이 없기 때문입니다. 위쪽 안내의 [허용]을 누르면 다음 동기화 때 올라갑니다.', syncComparing: 'Google Drive와 대조 중 {n}', driveUnavailable: '첨부 파일 {n}개가 이 기기에도 Google Drive에도 없습니다. 이 기기가 열어 보기 전에 삭제된 Drive 사본에만 있던 파일입니다. 첨부를 넣은 기기에서 동기화하면 다시 채워집니다.', imageNotSynced: '아직 동기화되지 않음: 사진을 넣은 기기에서 이 노트를 열고 동기화되게 하세요', welcomeLanguageHint: '메뉴는 기기 언어로 표시됩니다. 다른 언어로 쓰려면 여기서 고르세요.', languageSystem: '기기 언어', syncBadgeOffline: '오프라인', syncOfflineSuffix: '오프라인: 다시 연결되면 변경 내용을 Google Drive에 동기화합니다', countFiles: '첨부 파일 {n}개',
    printNote: '인쇄·PDF', printNoteHelp: '이 노트를 인쇄하거나 PDF로 저장', importing: '가져오는 중…', imported: '{n}개 노트를 가져왔습니다.', importUnchanged: '{n}개는 이미 있어서 그대로 두었습니다.', importMissing: '첨부 파일 {n}개가 빠져 있어 해당 노트는 첨부 없이 들어왔습니다.', exportMissing: '다운로드했지만 첨부 파일 {n}개를 넣지 못했습니다. Google Drive에만 있는 파일이라면 인터넷에 연결한 뒤 다시 내보내세요.', busy: '처리 중…',
    
    
    
    
    failed: '작업 실패', saveFailed: '저장 실패. 내용을 복사하거나 다시 편집하여 저장을 재시도하세요.', issues: '읽을 수 없는 파일 {n}개. 원본을 확인하세요.', missingImage: '이미지를 열 수 없습니다.',
  },
  en: {
    textStyles: 'Text styles', paragraphTools: 'Paragraphs and lists', customColor: 'Custom color',
    colorGray: 'Gray', colorTeal: 'Teal', colorBrown: 'Brown', colorOrange: 'Orange', colorGold: 'Gold', colorPink: 'Pink', colorIndigo: 'Indigo',
    taskType:'Type', taskDetails:'Details', gridTable:'Table', addRow:'Add row', removeRow:'Remove row', addColumn:'Add column', removeColumn:'Remove last column', removeTable:'Remove table', columnLabel:'Column {n}', cellLabel:'Cell {n}',
    highlightColor:'Highlight color', insertMenu:'Insert', tableFormat:'Table tools', insertImage:'Insert image', otherImportFiles:'Other import files',
    paragraphStyle:'Paragraph', normalText:'Body text', moreFormat:'More formatting', alignLeft:'Align left', alignCenter:'Align center', alignRight:'Align right', alignJustify:'Justify', indent:'Indent', outdent:'Outdent', checklist:'Checklist', richTable:'Rich table', mergeCell:'Merge with right cell', splitCell:'Split horizontally', cellWidth:'Column width', fontFamily:'Font', fontScale:'Text size', highlight:'Highlight', insertLink:'Insert or edit link', linkAddress:'Enter a web address. Clear it to remove an existing link.', invalidLink:'Enter a valid HTTP or HTTPS address.', selectRichCell:'Select a cell in a rich table first.', columnWidthPrompt:'Enter the column width in pixels (10–999).', imageSize:'Image size', imageWidthPrompt:'Enter a width percentage (1–100).', imageCaption:'Image caption',
    underline:'Underline', textColor:'Text color', clearFormat:'Clear formatting', colorInk:'Ink', colorBlue:'Blue', colorGreen:'Green', colorRed:'Red', colorPurple:'Purple',
    strike: 'Strikethrough', numbered: 'Numbered list', codeBlock: 'Code block', divider: 'Divider',
    todo: 'To-do list', taskDone: 'Done', task: 'Task', addTask: 'Add task', removeTask: 'Remove task', createdDate: 'Created',
    home: 'Return to the All notes home screen', exportFormat: 'File format', formatZip: 'Plain Notes backup (.zip)', formatText: 'Plain text (.txt)', downloadExport: 'Download',
    exportBackupHelp: 'Keeps notes, attachments and note properties. Exporting all excludes notes in Trash and empty folders.',
    deleteForever: 'Delete forever', menuTrash: "Move to Trash", menuFavorite: "Add to Favorites", menuUnfavorite: "Remove from Favorites", menuFolder: "Move to folder…", menuTag: "Add tag…", askFolder: "Move {n} notes to this folder", askTag: "Add this tag to {n} notes", menuApply: "Apply", confirmDeleteForeverMany: "Permanently delete {n} notes? With Google Drive sync they are also removed from your other devices, and in Drive they go to the trash, where they can be restored for 30 days. Without sync this cannot be undone.", confirmDeleteForever: 'Permanently delete this note? With Google Drive sync it is also removed from your other devices, and in Drive it goes to the trash, where it can be restored for 30 days. Without sync this cannot be undone.', deletedForever: 'Note permanently deleted.', trashRetention: 'Automatically deleted after 30 days in Trash',
    emptyTrash: 'Empty Trash', confirmEmptyTrash: 'Permanently delete all {n} notes in Trash? This includes notes hidden by search. With Google Drive sync they are also removed from your other devices, and in Drive they go to the trash for 30 days. Without sync this cannot be undone.', trashEmptied: 'Trash emptied.', trashRemaining: '{n} notes could not be deleted and remain in Trash.',
    exportPortableHelp: 'Multiple notes or notes with attachments are packaged in a ZIP with files in this format.',
    preparingExport: 'Preparing export…', downloaded: 'Export downloaded.',
    importExisting: 'Import existing note', scrollNote: 'Note scroll position', mobileMenu: 'Menu', draftRecovered: 'Recovered a pending edit from this browser.',
    connectCloud:'Sync with Google Drive', deviceOnly:'Use this device only', cloudWelcome:'No Plain Notes account is needed. Notes are saved on this computer. To use the same notes on your phone or another computer, connect your own Google Drive.', 
    reviewCapture:'Review captured text', captureTitle:'Note title', captureSource:'Source URL', captureText:'Selected text', captureShortened:'Only the first 100,000 characters of the selection were captured.', saveCapture:'Save as new note',
    
    backToNotes: 'Back to notes',
    welcomeStorage: 'Where would you like to store your notes?',
    
    driveFolderHelp: 'Connect your own Google Drive to use the same notes on your other devices. They are kept in a "Plain Notes" folder there, and Plain Notes cannot see anything else in your Drive. Sync then runs on its own.',
    driveHelpFolder: 'Your notes are kept in a "Plain Notes" folder in your Google Drive.',
    driveHelpPrivacy: 'Plain Notes can see only that folder, nothing else in your Drive.',
    driveHelpAuto: 'Sync runs on its own: a few seconds after you edit, and while Plain Notes is open, every minute when in use or every 5 minutes when idle.',
    driveHelpOffline: 'Each device keeps all notes and works offline. If a note is edited in two places, both versions are kept.',
    
    driveConnect: 'Connect Google Drive', driveManage: 'Manage sync', driveSyncNow: 'Sync now', driveDisconnect: 'Disconnect',
    
    driveDeleteSynced: "Delete Drive copy", driveDeleteHeading: "Delete the copy in Google Drive?", driveDeleteWhat: 'This permanently deletes the "Plain Notes" folder in your Google Drive, the copy your devices use to exchange notes. It does not go to Drive\'s trash.', driveDeleteHere: 'The notes saved on this device are not deleted; they stay here. Sync is turned off on this device.', driveDeleteOthers: 'Notes already on your other devices stay there too, but those devices stop syncing. Connecting again starts a new folder from that device\'s notes.', driveDeleteFinal: 'The Drive copy cannot be restored. If you want, first back up with Export… → All notes.', driveDeleteConfirm: 'Delete', driveDeleting: "Deleting the synced notes from Google Drive… This can take a few minutes; keep this window open.", driveDeletingDownload: "First downloading attachments that are only in Google Drive… {n}. Keep this window open.", driveDeletingFiles: "Deleting from Google Drive… {n} files. Keep this window open.", driveDeleted: "Deleted the copy in Google Drive. The notes on this device are unchanged.", driveDeletedKept: "Deleted the synced notes that Plain Notes put in Google Drive. The “Plain Notes” folder is still in your Drive because it also holds files Plain Notes didn't create; delete them in Google Drive if you don't need them. The notes on this device are unchanged.", cancel: 'Cancel', collapseSidebar: 'Collapse menu', expandSidebar: 'Expand menu', collapseList: 'Collapse note list', expandList: 'Expand note list', syncedSuffix: 'Synced to Google Drive', syncingSuffix: 'Syncing…', syncProblemSuffix: 'Check sync', sharedNote: 'Shared text', statusLabel: 'Status', welcomeNoSignIn: 'No Plain Notes sign-in is needed, and your notes are not sent anywhere.', welcomeFolder: 'Choose a folder for my notes', folderLocationHint: 'Browsers show only a folder\'s name, never its full path, so pick a place you will recognise, for example Documents › Plain Notes (create the folder in the picker).', folderChosen: 'Notes are saved in the folder “{name}”.', syncCountNotes: "notes {n}", syncCountFiles: "attachments {n}", folderWaitSync: "Sync is running. Change the folder once it finishes.", folderWorkWrite: "Saving your notes in the folder… {n}. Keep this window open.", folderWorkRelease: "Bringing attachments back into this browser… {n}. Keep this window open.", folderStopped: "Stopped saving to the folder. Your notes are kept in this browser again; the files in the folder stay where they are.", storageFolder: 'In the folder “{name}” on this computer, as ordinary files. This browser keeps a working copy of the text for speed; attachments are kept only in the folder.', folderChoose: 'Save notes in a folder on this computer', folderStop: 'Stop using the folder', folderStopConfirm: 'Stop saving notes in the folder? Attachments come back into this browser first; the files in the folder stay where they are.', folderNeedsPermission: 'Plain Notes needs your permission to keep saving into the folder “{name}”.', folderAllow: 'Allow', folderRestoreAsk: 'The folder “{name}” has {n} notes saved by Plain Notes. Bring them back into Plain Notes?', folderRestored: 'Brought back {n} notes from the folder.', folderDontEdit: 'Plain Notes keeps this folder up to date. Edits, renames or moves made to the files outside Plain Notes are not read back, so make changes in Plain Notes.', browserStorageWarning: 'Notes are saved in this browser\'s storage on this device. They can be erased if you clear this browser\'s history and site data, if the device runs very low on space, or, in Safari, if Plain Notes is not added to the Home Screen and goes unused for a few weeks. To keep a safe copy, choose a folder for your notes (on a computer) or turn on Google Drive sync.', usageFolder: '{size} in the folder', storageProtected: 'The browser keeps this storage even when space runs low.', storageNotProtected: 'The browser may clear this storage when space runs low; creating a shortcut or turning on Google Drive sync protects your notes.', exportDriveStale: 'Google Drive sync is not up to date right now (see the sync window), so the Drive copy may be missing recent changes. Export now if you need a backup today.', exportNotes: 'Export…', exportHeading: 'Export notes', exportWhat: 'What to export', exportScopeSelected: 'Selected notes ({n})', exportScopeFolder: 'One folder', exportScopeAll: 'All notes', exportDriveOn: 'Your full backup is already in Google Drive: the "Plain Notes" folder holds every note and attachment as files and stays up to date on its own. Export when you want a copy somewhere else or a single file.', exportDriveOff: 'Tip: turn on Sync with Google Drive in Settings, and a full backup is kept in your own Drive automatically, as files you can open anywhere.', attachmentsHelp: "Notes are always kept in full on every device. Attachments added on your other devices download only when you open them, so large files don't fill this device. Download them all to open them without internet (new ones are then kept here too), or remove the downloaded ones to free space: they stay in Google Drive and download again when opened.", keepAttachments: "Download all attachments to this device", releaseSpace: "Remove downloaded attachments", releaseDone: 'Removed {n} downloaded attachments ({size}) from this device. They stay in Google Drive and download again when opened.', usageDriveOnly: '{n} only in Drive', driveDeleteAttachments: 'Attachments that a device never opened exist only in Drive; deleting removes them for that device. This device first downloads the ones it is missing.', disconnectStubs: 'Attachments that are only in Google Drive can\'t be opened on this device until you connect again.', usageNotes: 'Notes: {n}', usageFiles: 'Attachments: {n}', usageSize: '{size} used', usageFree: 'about {size} free in this browser', usageLow: 'Space is running low in this browser: turn on Google Drive sync or export a backup.', driveUsage: 'In Google Drive: {n} files · {size}', updateReady: 'A new version of Plain Notes is ready.', updateReload: 'Reload', updateLater: 'Later', skip: 'Skip', emptyHelp: 'Write down your thoughts, paste text from articles or conversations, or import existing notes.', emptyStorageWeb: 'No sign-in needed. Notes are saved only on this device. To sync with your other devices, connect Google Drive in Settings.', installAdd: 'Install as an app', installIntro: "You can install Plain Notes as an app: it opens in its own window, with an icon on your desktop or home screen. Here is how in each browser:", installWayChrome: "Chrome on a computer: menu ⋮ → Cast, save and share → Install page as app.", installWayEdge: "Edge: menu … → Apps → Install this site as an app.", installWayAndroid: "Android (Chrome): menu ⋮ → Add to Home screen → Install.", installWayIos: "iPhone and iPad (Safari): Share → Add to Home Screen.", installWaySafari: "Safari on a Mac: File → Add to Dock.", cloudWelcomeWeb: 'No Plain Notes sign-in is needed. The notes you see are saved only on this device, in this browser\'s storage, and are not sent anywhere. To use them on your other devices, connect your own Google Drive.', storageWhereLabel: 'Where your notes are', driveNotConnected: 'Off — notes stay on this device only.', installApp: 'Use it as an app', installDone: 'Plain Notes is installed as an app on this device.', driveVaultGone: "Off — the “Plain Notes” folder in your Google Drive was deleted (from another device or in Drive), so sync stopped here. The notes on this device are unchanged; choose Connect Google Drive to put them back in Drive.", driveExpired: 'Your Google sign-in expired. Choose Connect Google Drive to reconnect; your notes are unchanged.', driveFirstSync: 'Connected. First sync in progress — this can take a while with many notes.', driveSignInAgain: "Google asks to confirm the sign-in about once an hour. Choose Sync now to continue; your notes are safe on this device.", newFolderChoice: "New folder…", folderActions: "Folder options: {name}", tagActions: "Tag options: {name}", renameFolder: "Rename folder…", renameTag: "Rename tag…", deleteFolderKeep: "Delete folder, keep notes", deleteFolderNotes: "Delete folder and its notes", deleteTag: "Remove tag from all notes", tagName: "Tag name", rename: "Rename", renameFolderMerge: "A folder named “{name}” already exists: the notes will join it.", renameTagMerge: "The tag “{name}” already exists: the notes will share it.", confirmDeleteFolderKeep: "Delete the folder “{name}”? Its {n} notes stay, without a folder.", confirmDeleteFolderNotes: "Delete the folder “{name}” and move its {n} notes to Trash? You can restore them from Trash for 30 days.", folderDeleted: "Deleted the folder “{name}”. {n} notes are now without a folder.", folderDeletedNotes: "Deleted the folder “{name}” and moved {n} notes to Trash.", confirmDeleteTag: "Remove the tag “{name}” from every note? The notes stay.",
    driveAuto: 'On · last synced {n}', driveProblem: 'Sync problem: {n} It will try again shortly on its own.',
    timeJustNow: 'just now', timeMinutes: '{n} min ago', syncBadgeOn: 'Synced · {n}', syncBadgeBusy: 'Syncing…', syncBadgeProblem: 'Check sync', driveNotConfigured: 'This build has no Google client configured. See docs/GOOGLE-DRIVE-SETUP.md.',
    driveWaiting: 'Choose your account and allow access in the Google window that opened. This window continues on its own afterwards…', driveSyncing: 'Syncing…', driveNever: 'Not synced yet.',
    driveConfirmDisconnect: 'Disconnect Google Drive on this device? The notes on this device stay.',
    
    
    
    
    
    transfer: 'Import / Export',
    selectedCount: '{n} selected', clearSelection: 'Clear selection',
    batchUpdated: 'Updated {n} notes.', batchSkipped: 'Skipped {n} notes.',
    createFolder: 'New folder', folderName: 'Folder name', create: 'Create', importedFolders: 'Imported {n} folders.',
    displayName: 'Display name', notetakerDisplayName: "Notetaker's display name", displayNameHint: 'Enter your name', personalBrand: '{name}’s Notes', welcome: 'Hi, notetaker! What’s your name?', continue: 'Continue',
    addFile: 'Add file', editorSize: 'Editor text size', emptyTags: 'Add tags',
    newNote: 'New note', all: 'All notes', favorites: 'Favorites', trash: 'Trash', folders: 'Folders', tags: 'Tags', settings: 'Settings', search: 'Search notes',
    import: 'Import', folderImport: 'Import folder', empty: 'Start with a note', untitled: 'Untitled note',
    title: 'Title', bold: 'Bold', italic: 'Italic', bullet: 'List', quote: 'Quote', code: 'Code',
    attachments: 'Attachments', folder: 'Folder', noFolder: 'Unfiled', bodyHint: 'Write your note here…', original: 'Original conversation',
    storedInBrowser: 'Saved on this device', saving: 'Saving…', saved: 'Saved', unsaved: 'Waiting to save', conflict: 'File changed on disk. Save your edits to a copy.', copyOnDisk: 'Sync copy · Read-only',
    keepCopy: 'Save as copy', restored: 'Note restored.', trashed: 'Moved to trash.', restore: 'Restore', remove: 'Delete', star: 'Add favorite', unstar: 'Remove favorite', pinned: '★', notPinned: '☆', unattach: 'Remove attachment',
    vaultChanged: 'Another window changed the vault. Copy your edits, then reload.',
    language: 'Language', appearance: 'Appearance', system: 'System', light: 'Light', dark: 'Dark', close: 'Close', 
    
    
    summary: 'Summary', 
    noResults: 'No notes to display.', noFolders: 'No folders yet.', noTags: 'Add tags to your notes.', backAgainToExit: 'Press Back again to leave Plain Notes.', count: '{n} notes', shareFileHelp: 'Open it, save it to Files or send it to another app with the share sheet.', shareFileOpen: 'Open or save…', driveFolderWaiting: "{n} attachments kept in the notes folder could not be sent to Google Drive, because this browser may not read the folder right now. Choose Allow on the notice at the top, and they go with the next sync.", syncComparing: 'comparing with Google Drive {n}', driveUnavailable: "{n} attachments are neither on this device nor in Google Drive: they were only in a Drive copy that was deleted before this device opened them. Sync the device where they were added to bring them back.", imageNotSynced: "not synced yet: open this note on the device where the picture was added, and let it sync", welcomeLanguageHint: "Menus are shown in your device's language. To use another language, choose it here.", languageSystem: 'Device language', syncBadgeOffline: 'Offline', syncOfflineSuffix: 'Offline: changes sync to Google Drive when you are back online', countFiles: '{n} attachments',
    printNote: 'Print / PDF', printNoteHelp: 'Print this note or save it as a PDF', importing: 'Importing…', imported: 'Imported {n} notes.', importUnchanged: '{n} were already here and were left as they are.', importMissing: '{n} attachments were missing from the file, so those notes came in without them.', exportMissing: 'Downloaded, but {n} attachments could not be included. If they are kept only in Google Drive, connect to the internet and export again.', busy: 'Working…',
    
    
    
    
    failed: 'Operation failed', saveFailed: 'Save failed. Copy your text or edit again to retry.', issues: '{n} unreadable note files. Check the source files.', missingImage: 'Image unavailable.',
  },
};

export const languages = [
  ['en', 'English'], ['ar', 'العربية'], ['bn', 'বাংলা'], ['de', 'Deutsch'],
  ['es', 'Español'], ['fa', 'فارسی'], ['fr', 'Français'], ['he', 'עברית'],
  ['hi', 'हिन्दी'], ['id', 'Bahasa Indonesia'], ['it', 'Italiano'],
  ['ja', '日本語'], ['ko', '한국어'], ['nl', 'Nederlands'], ['pl', 'Polski'],
  ['pt-BR', 'Português (Brasil)'], ['ru', 'Русский'], ['th', 'ไทย'],
  ['tr', 'Türkçe'], ['uk', 'Українська'], ['vi', 'Tiếng Việt'],
  ['zh-Hans', '简体中文'], ['zh-Hant', '繁體中文'],
];

