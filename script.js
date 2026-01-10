// Biến toàn cục
let currentCardId = null;
let currentAiContext = ""; // Lưu ngữ cảnh cho AI (Ticket #07)

// Chuyển đổi giữa các Tab
function showTab(tabId) {
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.add('hidden'));
    document.getElementById('tab-' + tabId).classList.remove('hidden');
    
    document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
    event.currentTarget.classList.add('active');

    if(tabId === 'manage') loadAllCards();
    if(tabId === 'study' || tabId === 'ai-mode') updateCategories();
}

// --- QUẢN LÝ THẺ (CRUD) ---
function openModal(id = null, obj = '', def = '', cat = '') {
    document.getElementById('edit-id').value = id;
    document.getElementById('input-object').value = obj;
    document.getElementById('input-definition').value = def;
    document.getElementById('input-category').value = cat;
    document.getElementById('modal-title').innerText = id ? "Sửa Flashcard" : "Thêm Flashcard mới";
    document.getElementById('card-modal').classList.remove('hidden');
}

function closeModal() {
    document.getElementById('card-modal').classList.add('hidden');
}

async function saveCard() {
    const id = document.getElementById('edit-id').value;
    const obj = document.getElementById('input-object').value;
    const def = document.getElementById('input-definition').value;
    const cat = document.getElementById('input-category').value;

    if(!obj || !def) return alert("Vui lòng nhập đủ nội dung!");

    await eel.save_card_py(id, obj, def, cat)();
    closeModal();
    loadAllCards();
}

async function loadAllCards() {
    const filterCat = document.getElementById('manage-filter-category').value;
    const cards = await eel.get_all_cards_py(filterCat)();
    const tbody = document.getElementById('flashcard-table-body');
    tbody.innerHTML = '';
    
    cards.forEach(card => {
        tbody.innerHTML += `
            <tr class="hover:bg-slate-50 border-b border-[#e9daa1]">
                <td class="p-4"><input type="checkbox" class="card-checkbox" value="${card.id}"></td>
                <td class="p-4 font-medium">${card.object}</td>
                <td class="p-4 text-sm opacity-80">${card.definition}</td>
                <td class="p-4"><span class="bg-[#e9daa1] text-[#4e382d] px-2 py-1 rounded text-xs font-bold">${card.category}</span></td>
                <td class="p-4 text-center">
                    <button onclick="openModal(${card.id}, '${card.object}', '${card.definition}', '${card.category}')" class="text-[#968be5] hover:text-[#4e382d]"><i class="fas fa-edit"></i></button>
                </td>
            </tr>
        `;
    });
    updateCategories();
}

function toggleSelectAll() {
    const isChecked = document.getElementById('select-all').checked;
    document.querySelectorAll('.card-checkbox').forEach(cb => cb.checked = isChecked);
}

async function deleteSelected() {
    const selectedIds = Array.from(document.querySelectorAll('.card-checkbox:checked')).map(cb => parseInt(cb.value));
    if (selectedIds.length === 0) return alert("Vui lòng chọn ít nhất một thẻ!");
    if (confirm(`Bạn có chắc muốn xóa ${selectedIds.length} thẻ đã chọn?`)) {
        await eel.delete_multiple_cards_py(selectedIds)();
        loadAllCards();
    }
}

async function importExcel() {
    const result = await eel.import_from_excel_py()();
    if (result) {
        alert(result);
        loadAllCards();
    }
}

// --- [NEW] CHẾ ĐỘ HỌC SRS (Ticket #02, #03, #04, #05) ---

let currentStudyMode = 'due'; // Mặc định là học đúng hạn

async function startStudy(mode = 'due') {
    currentStudyMode = mode; // Lưu mode hiện tại
    const cat = document.getElementById('study-category').value;
    
    // Ẩn màn hình "Hoàn thành" nếu đang hiện
    document.getElementById('study-finished').classList.add('hidden');
    
    // Gọi hàm lấy thẻ với mode tương ứng
    const card = await eel.get_due_card_py(cat, mode)();
    
    if(card) {
        currentCardId = card.id;
        
        // Hiển thị container thẻ
        document.getElementById('card-container').classList.remove('hidden');
        
        // Reset trạng thái thẻ
        document.getElementById('flashcard-inner').classList.remove('flipped');
        
        // Ẩn các nút SRS (chờ lật thẻ mới hiện)
        document.getElementById('srs-buttons').classList.add('hidden');
        
        // Điền dữ liệu
        document.getElementById('card-object').innerText = card.object;
        document.getElementById('card-definition').innerText = card.definition;
        document.getElementById('user-answer').value = '';
        
    } else {
        // HẾT BÀI -> Hiện màn hình tùy chọn Cram Mode
        document.getElementById('card-container').classList.add('hidden');
        document.getElementById('study-finished').classList.remove('hidden');
    }
}

function showDefinition() {
    // Nếu đã lật rồi thì không làm gì cả (tránh lật lại mặt trước)
    if (document.getElementById('flashcard-inner').classList.contains('flipped')) return;

    document.getElementById('flashcard-inner').classList.add('flipped');
    document.getElementById('srs-buttons').classList.remove('hidden');
}

async function submitRating(rating) {
    if (currentCardId === null) return;
    
    await eel.update_card_progress_py(currentCardId, rating)();
    
    // Tiếp tục học với mode hiện tại (due, ahead, hoặc hard)
    startStudy(currentStudyMode);
}

// [NEW] Thêm sự kiện phím tắt (Space để lật thẻ)
document.addEventListener('keydown', function(event) {
    // Chỉ hoạt động khi đang ở tab Study và thẻ đang hiện
    if (!document.getElementById('tab-study').classList.contains('hidden') && 
        !document.getElementById('card-container').classList.contains('hidden')) {
        
        if (event.code === 'Enter') {
            event.preventDefault(); // Chặn cuộn trang
            showDefinition();
        }
    }
});

// --- [UPDATED] CHẾ ĐỘ AI (Ticket #07 - Stateless) ---

async function generateAIQuestion() {
    const cat = document.getElementById('ai-category').value;
    const count = document.getElementById('ai-count').value;
    
    document.getElementById('ai-setup').classList.add('hidden');
    document.getElementById('ai-chat').classList.remove('hidden');
    document.getElementById('ai-question').innerText = "Gemini đang suy nghĩ câu hỏi...";
    
    // Backend trả về dict: {question: "...", context: "..."}
    const result = await eel.get_ai_question_py(cat, count)();
    
    document.getElementById('ai-question').innerText = result.question;
    currentAiContext = result.context; // Lưu context vào biến toàn cục JS
}

async function submitAIAnswer() {
    const answer = document.getElementById('ai-answer').value;
    document.getElementById('ai-feedback-container').classList.remove('hidden');
    document.getElementById('ai-feedback').innerText = "Đang đợi AI đánh giá...";
    
    // Gửi kèm context cũ lên để AI nhớ đề bài
    const feedback = await eel.get_ai_feedback_py(answer, currentAiContext)();
    document.getElementById('ai-feedback').innerText = feedback;
}

// --- CÁC HÀM HỖ TRỢ KHÁC ---

async function updateCategories() {
    const cats = await eel.get_categories_py()();
    const filterSelect = document.getElementById('manage-filter-category');
    const currentFilter = filterSelect.value;
    
    let options = '<option value="all">Tất cả</option>';
    cats.forEach(c => {
        options += `<option value="${c}">${c}</option>`;
    });
    filterSelect.innerHTML = options;
    filterSelect.value = currentFilter;
    
    [document.getElementById('study-category'), document.getElementById('ai-category')].forEach(s => {
        const val = s.value;
        s.innerHTML = options;
        s.value = val;
    });
}

function saveSettings() {
    const key = document.getElementById('api-key').value;
    eel.save_settings_py(key);
    alert("Đã lưu cài đặt!");
}