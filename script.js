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

async function startStudy() {
    const cat = document.getElementById('study-category').value;
    
    // Gọi hàm lấy thẻ ĐẾN HẠN (Due Card) thay vì Random
    const card = await eel.get_due_card_py(cat)();
    
    if(card) {
        currentCardId = card.id;
        
        // Hiển thị container
        document.getElementById('card-container').classList.remove('hidden');
        
        // Reset trạng thái thẻ: Xóa class flipped để quay về mặt trước
        document.getElementById('flashcard-inner').classList.remove('flipped');
        
        // Reset nút bấm: Hiện nút "Hiện đáp án", ẩn các nút SRS
        document.getElementById('btn-show-answer').classList.remove('hidden');
        document.getElementById('srs-buttons').classList.add('hidden');
        
        // Điền dữ liệu
        document.getElementById('card-object').innerText = card.object;
        document.getElementById('card-definition').innerText = card.definition;
        document.getElementById('user-answer').value = '';
        
    } else {
        alert("Tuyệt vời! Bạn đã hoàn thành tất cả thẻ cần ôn tập hôm nay.");
        document.getElementById('card-container').classList.add('hidden');
    }
}

function showDefinition() {
    // Thêm class flipped để kích hoạt CSS 3D rotate
    document.getElementById('flashcard-inner').classList.add('flipped');
    
    // Ẩn nút "Hiện đáp án", hiện các nút đánh giá
    document.getElementById('btn-show-answer').classList.add('hidden');
    document.getElementById('srs-buttons').classList.remove('hidden');
}

async function submitRating(rating) {
    if (currentCardId === null) return;
    
    // Gửi đánh giá về Backend để tính toán ngày ôn tiếp theo
    await eel.update_card_progress_py(currentCardId, rating)();
    
    // Chuyển ngay sang thẻ tiếp theo
    startStudy();
}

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