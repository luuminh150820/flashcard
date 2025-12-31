// Chuyển đổi giữa các Tab
function showTab(tabId) {
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.add('hidden'));
    document.getElementById('tab-' + tabId).classList.remove('hidden');
    
    document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
    event.currentTarget.classList.add('active');

    if(tabId === 'manage') loadAllCards();
    if(tabId === 'study' || tabId === 'ai-mode') updateCategories();
}

// --- QUẢN LÝ THẺ ---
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

let lastCardId = null;

// --- QUẢN LÝ THẺ (CẬP NHẬT) ---
async function loadAllCards() {
    const filterCat = document.getElementById('manage-filter-category').value;
    const cards = await eel.get_all_cards_py(filterCat)();
    const tbody = document.getElementById('flashcard-table-body');
    tbody.innerHTML = '';
    
    cards.forEach(card => {
        tbody.innerHTML += `
            <tr class="hover:bg-slate-50 border-b">
                <td class="p-4"><input type="checkbox" class="card-checkbox" value="${card.id}"></td>
                <td class="p-4 font-medium">${card.object}</td>
                <td class="p-4 text-slate-600 text-sm">${card.definition}</td>
                <td class="p-4"><span class="bg-indigo-100 text-indigo-700 px-2 py-1 rounded text-xs">${card.category}</span></td>
                <td class="p-4 text-center">
                    <button onclick="openModal(${card.id}, '${card.object}', '${card.definition}', '${card.category}')" class="text-blue-600"><i class="fas fa-edit"></i></button>
                </td>
            </tr>
        `;
    });
    updateCategories(); // Cập nhật lại list category ở các dropdown khác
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

// --- CHẾ ĐỘ HỌC TRUYỀN THỐNG ---
let currentCard = null;

async function startStudy() {
    const cat = document.getElementById('study-category').value;
    // Gửi kèm lastCardId xuống Python để nó né ra
    const card = await eel.get_random_card_py(cat, lastCardId)();
    
    if(card) {
        lastCardId = card.id; // Lưu lại ID card hiện tại
        document.getElementById('card-container').classList.remove('hidden');
        document.getElementById('card-object').innerText = card.object;
        document.getElementById('card-definition').innerText = card.definition;
        document.getElementById('card-definition').classList.add('hidden');
        document.getElementById('user-answer').value = '';
    } else {
        alert("Không còn thẻ nào khác hoặc danh mục trống!");
    }
}

function showDefinition() {
    document.getElementById('card-definition').classList.remove('hidden');
}

function nextCard() {
    startStudy();
}

// --- CHẾ ĐỘ AI ---
async function generateAIQuestion() {
    const cat = document.getElementById('ai-category').value;
    const count = document.getElementById('ai-count').value;
    
    document.getElementById('ai-setup').classList.add('hidden');
    document.getElementById('ai-chat').classList.remove('hidden');
    document.getElementById('ai-question').innerText = "Gemini đang soạn câu hỏi...";
    
    const question = await eel.get_ai_question_py(cat, count)();
    document.getElementById('ai-question').innerText = question;
}

async function submitAIAnswer() {
    const answer = document.getElementById('ai-answer').value;
    document.getElementById('ai-feedback-container').classList.remove('hidden');
    document.getElementById('ai-feedback').innerText = "Đang đợi AI đánh giá...";
    
    const feedback = await eel.get_ai_feedback_py(answer)();
    document.getElementById('ai-feedback').innerText = feedback;
}

// Cập nhật danh sách Category vào các Select box
async function updateCategories() {
    const cats = await eel.get_categories_py()();
    const filterSelect = document.getElementById('manage-filter-category');
    const currentFilter = filterSelect.value;
    
    let options = '<option value="all">Tất cả</option>';
    cats.forEach(c => {
        options += `<option value="${c}">${c}</option>`;
    });
    filterSelect.innerHTML = options;
    filterSelect.value = currentFilter; // Giữ nguyên lựa chọn đang lọc
    
    // Cập nhật các select khác (Study, AI)
    [document.getElementById('study-category'), document.getElementById('ai-category')].forEach(s => {
        const val = s.value;
        s.innerHTML = options;
        s.value = val;
    });
}

// Lưu API Key
function saveSettings() {
    const key = document.getElementById('api-key').value;
    eel.save_settings_py(key);
    alert("Đã lưu cài đặt!");
}