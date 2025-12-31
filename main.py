import eel
import sqlite3
import os
import pandas as pd
from tkinter import Tk, filedialog
from google import genai
from dotenv import load_dotenv, set_key

# 1. CẤU HÌNH BAN ĐẦU
load_dotenv()
DB_PATH = "database.db"

def init_db():
    """Khởi tạo database và bảng nếu chưa tồn tại"""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS flashcards (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            object TEXT NOT NULL,
            definition TEXT NOT NULL,
            category TEXT
        )
    ''')
    conn.commit()
    conn.close()

init_db()

# Biến toàn cục lưu ngữ cảnh cho AI
ai_context = ""

def get_ai_client():
    """Khởi tạo Gemini Client từ API Key trong .env"""
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key or api_key == "your_api_key_here":
        return None
    try:
        return genai.Client(api_key=api_key)
    except:
        return None

# --- CÁC HÀM XỬ LÝ LOGIC (EXPOSED TO JS) ---

@eel.expose
def get_all_cards_py(category_filter="all"):
    """Lấy danh sách thẻ, lọc theo category và sắp xếp Alphabet"""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    if category_filter == "all":
        cursor.execute("SELECT * FROM flashcards ORDER BY object COLLATE NOCASE ASC")
    else:
        cursor.execute("SELECT * FROM flashcards WHERE category=? ORDER BY object COLLATE NOCASE ASC", (category_filter,))
    
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]

@eel.expose
def save_card_py(card_id, obj, definition, category):
    """Thêm mới hoặc cập nhật thẻ"""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    if card_id: # Update
        cursor.execute("UPDATE flashcards SET object=?, definition=?, category=? WHERE id=?", 
                       (obj, definition, category, card_id))
    else: # Insert
        cursor.execute("INSERT INTO flashcards (object, definition, category) VALUES (?, ?, ?)", 
                       (obj, definition, category))
    conn.commit()
    conn.close()
    return True

@eel.expose
def delete_card_py(card_id):
    """Xóa 1 thẻ"""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("DELETE FROM flashcards WHERE id=?", (card_id,))
    conn.commit()
    conn.close()
    return True

@eel.expose
def delete_multiple_cards_py(ids_list):
    """Xóa nhiều thẻ cùng lúc"""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.executemany("DELETE FROM flashcards WHERE id=?", [(i,) for i in ids_list])
    conn.commit()
    conn.close()
    return True

@eel.expose
def get_categories_py():
    """Lấy danh sách các Category duy nhất để làm menu lọc"""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("SELECT DISTINCT category FROM flashcards WHERE category IS NOT NULL AND category != '' ORDER BY category ASC")
    cats = [row[0] for row in cursor.fetchall()]
    conn.close()
    return cats

@eel.expose
def get_random_card_py(category, last_id=None):
    """Lấy 1 thẻ ngẫu nhiên, đảm bảo không lặp lại thẻ vừa hiện (nếu danh sách > 1)"""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    # Đếm tổng số thẻ thỏa mãn điều kiện lọc
    count_query = "SELECT COUNT(*) FROM flashcards WHERE 1=1"
    params = []
    if category != "all":
        count_query += " AND category=?"
        params.append(category)
    
    cursor.execute(count_query, params)
    total = cursor.fetchone()[0]
    
    # Truy vấn lấy thẻ ngẫu nhiên
    query = "SELECT * FROM flashcards WHERE 1=1"
    final_params = []
    if category != "all":
        query += " AND category=?"
        final_params.append(category)
    
    # Nếu có nhiều hơn 1 thẻ, thì mới loại trừ thẻ cũ để tránh lặp
    if last_id and total > 1:
        query += " AND id != ?"
        final_params.append(last_id)
        
    query += " ORDER BY RANDOM() LIMIT 1"
    cursor.execute(query, final_params)
    row = cursor.fetchone()
    conn.close()
    return dict(row) if row else None

@eel.expose
def import_from_excel_py():
    """Mở hộp thoại chọn file Excel và import vào DB"""
    root = Tk()
    root.withdraw() # Ẩn cửa sổ chính của tkinter
    root.attributes("-topmost", True) # Đưa hộp thoại lên trên cùng
    file_path = filedialog.askopenfilename(filetypes=[("Excel files", "*.xlsx *.xls")])
    root.destroy()
    
    if not file_path:
        return None
    
    try:
        # Đọc 3 cột đầu tiên, bỏ qua tiêu đề nếu có (hoặc coi dòng 1 là data)
        df = pd.read_excel(file_path, header=None).iloc[:, :3]
        df.columns = ['object', 'definition', 'category']
        # Loại bỏ các dòng bị trống Object hoặc Definition
        df = df.dropna(subset=['object', 'definition'])
        
        conn = sqlite3.connect(DB_PATH)
        df.to_sql('flashcards', conn, if_exists='append', index=False)
        conn.close()
        return f"Thành công! Đã nhập {len(df)} thẻ từ file Excel."
    except Exception as e:
        return f"Lỗi Import: {str(e)}"

# --- LOGIC GEMINI AI (SDK MỚI) ---

@eel.expose
def get_ai_question_py(category, count):
    global ai_context
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    if category == "all":
        cursor.execute("SELECT object, definition FROM flashcards ORDER BY RANDOM() LIMIT ?", (count,))
    else:
        cursor.execute("SELECT object, definition FROM flashcards WHERE category=? ORDER BY RANDOM() LIMIT ?", (category, count))
    
    cards = cursor.fetchall()
    conn.close()
    
    if not cards:
        return "Danh mục này không có đủ dữ liệu thẻ."

    context_str = "\n".join([f"- {c[0]}: {c[1]}" for c in cards])
    ai_context = context_str
    
    client = get_ai_client()
    if not client: return "Lỗi: API Key chưa đúng hoặc chưa cấu hình."

    prompt = f"""
    Dựa trên các kiến thức sau:
    {context_str}
    Hãy đặt MỘT câu hỏi kiểm tra hoặc tình huống thực tế ngắn gọn để tôi trả lời.
    """
    
    try:
        response = client.models.generate_content(model='gemini-2.0-flash', contents=prompt)
        return response.text
    except Exception as e:
        return f"Lỗi kết nối AI: {str(e)}"

@eel.expose
def get_ai_feedback_py(user_answer):
    global ai_context
    client = get_ai_client()
    if not client: return "Lỗi: API Key chưa đúng."

    prompt = f"""
    Kiến thức gốc: {ai_context}
    Câu trả lời của người dùng: "{user_answer}"
    Hãy nhận xét ngắn gọn xem họ trả lời đúng hay sai, cần bổ sung gì không.
    """
    
    try:
        response = client.models.generate_content(model='gemini-2.0-flash', contents=prompt)
        return response.text
    except Exception as e:
        return f"Lỗi kết nối AI: {str(e)}"

@eel.expose
def save_settings_py(api_key):
    """Lưu API Key vào file .env"""
    set_key(".env", "GEMINI_API_KEY", api_key)
    os.environ["GEMINI_API_KEY"] = api_key
    return True

# --- KHỞI CHẠY ỨNG DỤNG ---
if __name__ == '__main__':
    eel.init('web')
    
    # Cấu hình mở app (size có thể điều chỉnh tùy màn hình)
    try:
        eel.start('index.html', size=(1100, 850))
    except (SystemExit, MemoryError, KeyboardInterrupt):
        print("Ứng dụng đã đóng.")