import eel
import sqlite3
import os
import time  # Import thêm time để xử lý timestamp
import pandas as pd
from tkinter import Tk, filedialog
from google import genai
from dotenv import load_dotenv, set_key

# 1. CẤU HÌNH BAN ĐẦU
load_dotenv()
DB_PATH = "database.db"

def init_db():
    """Khởi tạo database và cập nhật cấu trúc bảng (Migration)"""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    # Tạo bảng gốc nếu chưa có
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS flashcards (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            object TEXT NOT NULL,
            definition TEXT NOT NULL,
            category TEXT
        )
    ''')
    
    # --- MIGRATION: Kiểm tra và thêm cột mới cho SRS nếu chưa tồn tại ---
    cursor.execute("PRAGMA table_info(flashcards)")
    columns = [info[1] for info in cursor.fetchall()]
    
    if 'next_review' not in columns:
        print("Đang cập nhật Database: Thêm cột next_review...")
        cursor.execute("ALTER TABLE flashcards ADD COLUMN next_review INTEGER DEFAULT 0")
    
    if 'interval' not in columns:
        print("Đang cập nhật Database: Thêm cột interval...")
        cursor.execute("ALTER TABLE flashcards ADD COLUMN interval INTEGER DEFAULT 0")
        
    if 'ease_factor' not in columns:
        print("Đang cập nhật Database: Thêm cột ease_factor...")
        cursor.execute("ALTER TABLE flashcards ADD COLUMN ease_factor REAL DEFAULT 2.5")
        
    if 'streak' not in columns:
        print("Đang cập nhật Database: Thêm cột streak...")
        cursor.execute("ALTER TABLE flashcards ADD COLUMN streak INTEGER DEFAULT 0")

    # --- OPTIMIZATION: Tạo Index cho cột next_review để query nhanh ---
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_next_review ON flashcards(next_review)")
    
    conn.commit()
    conn.close()

init_db()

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
    """Lấy danh sách thẻ để quản lý (giữ nguyên)"""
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
    """Thêm mới hoặc cập nhật nội dung thẻ (giữ nguyên logic cũ)"""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    if card_id: # Update nội dung, không reset tiến độ học
        cursor.execute("UPDATE flashcards SET object=?, definition=?, category=? WHERE id=?", 
                       (obj, definition, category, card_id))
    else: # Insert mới, các cột SRS sẽ nhận giá trị DEFAULT
        cursor.execute("INSERT INTO flashcards (object, definition, category) VALUES (?, ?, ?)", 
                       (obj, definition, category))
    conn.commit()
    conn.close()
    return True

@eel.expose
def delete_card_py(card_id):
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("DELETE FROM flashcards WHERE id=?", (card_id,))
    conn.commit()
    conn.close()
    return True

@eel.expose
def delete_multiple_cards_py(ids_list):
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.executemany("DELETE FROM flashcards WHERE id=?", [(i,) for i in ids_list])
    conn.commit()
    conn.close()
    return True

@eel.expose
def get_categories_py():
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("SELECT DISTINCT category FROM flashcards WHERE category IS NOT NULL AND category != '' ORDER BY category ASC")
    cats = [row[0] for row in cursor.fetchall()]
    conn.close()
    return cats

# --- [NEW] LOGIC LẤY THẺ HỌC (SRS) ---

@eel.expose
def get_due_card_py(category):
    """
    Lấy thẻ CẦN HỌC (Due Card) thay vì Random.
    Logic: Lấy thẻ có next_review <= thời gian hiện tại.
    """
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    current_time = int(time.time())
    
    query = "SELECT * FROM flashcards WHERE next_review <= ?"
    params = [current_time]
    
    if category != "all":
        query += " AND category=?"
        params.append(category)
        
    # Ưu tiên thẻ bị trễ hạn lâu nhất (ASC)
    query += " ORDER BY next_review ASC LIMIT 1"
    
    cursor.execute(query, params)
    row = cursor.fetchone()
    
    # FALLBACK: Nếu không có thẻ nào đến hạn, thử lấy thẻ mới (chưa học bao giờ - interval = 0)
    if not row:
        new_card_query = "SELECT * FROM flashcards WHERE interval = 0"
        new_card_params = []
        if category != "all":
            new_card_query += " AND category=?"
            new_card_params.append(category)
        
        new_card_query += " ORDER BY RANDOM() LIMIT 1"
        cursor.execute(new_card_query, new_card_params)
        row = cursor.fetchone()

    conn.close()
    return dict(row) if row else None

# --- [NEW] LOGIC CẬP NHẬT TIẾN ĐỘ (SRS) ---

@eel.expose
def update_card_progress_py(card_id, rating):
    """
    Cập nhật thuật toán SRS (SM-2 Simplified).
    rating: 1 (Again), 2 (Hard), 3 (Good), 4 (Easy)
    """
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    
    cursor.execute("SELECT * FROM flashcards WHERE id=?", (card_id,))
    card = dict(cursor.fetchone())
    
    interval = card['interval']
    ease = card['ease_factor']
    streak = card['streak']
    
    # Logic tính toán
    if rating == 1: # Again (Quên)
        new_interval = 0 # Reset về 0 để học lại ngay (hoặc 1 ngày tùy ý)
        streak = 0
        ease = max(1.3, ease - 0.2)
    elif rating == 2: # Hard (Khó)
        new_interval = max(1, interval * 1.2) # Ít nhất là 1 ngày
        ease = max(1.3, ease - 0.15)
        streak = 0 # Hard coi như ngắt chuỗi "thuộc lòng"
    elif rating == 3: # Good (Tốt)
        new_interval = max(1, interval * ease)
        streak += 1
    elif rating == 4: # Easy (Dễ)
        new_interval = max(1, interval * ease * 1.3)
        ease += 0.15
        streak += 1
        
    # Tính thời gian review tiếp theo (Giây)
    # 86400 giây = 1 ngày
    # Nếu new_interval = 0 (Again), set next_review = now + 60s (để hiện lại ngay sau 1 phút)
    if new_interval == 0:
        next_review_time = int(time.time()) + 60 
    else:
        next_review_time = int(time.time()) + int(new_interval * 86400)
    
    cursor.execute("""
        UPDATE flashcards 
        SET next_review=?, interval=?, ease_factor=?, streak=? 
        WHERE id=?
    """, (next_review_time, int(new_interval), ease, streak, card_id))
    
    conn.commit()
    conn.close()
    return True

@eel.expose
def import_from_excel_py():
    """Import Excel (Giữ nguyên, chỉ thêm try-except tốt hơn)"""
    root = Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    file_path = filedialog.askopenfilename(filetypes=[("Excel files", "*.xlsx *.xls")])
    root.destroy()
    
    if not file_path:
        return None
    
    try:
        df = pd.read_excel(file_path, header=None).iloc[:, :3]
        df.columns = ['object', 'definition', 'category']
        df = df.dropna(subset=['object', 'definition'])
        
        conn = sqlite3.connect(DB_PATH)
        # Khi import, các cột SRS sẽ tự động lấy giá trị DEFAULT (0, 0, 2.5, 0)
        df.to_sql('flashcards', conn, if_exists='append', index=False)
        conn.close()
        return f"Thành công! Đã nhập {len(df)} thẻ từ file Excel."
    except Exception as e:
        return f"Lỗi Import: {str(e)}"

# --- LOGIC GEMINI AI (UPDATED - STATELESS) ---

@eel.expose
def get_ai_question_py(category, count):
    # Không dùng global ai_context nữa
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    if category == "all":
        cursor.execute("SELECT object, definition FROM flashcards ORDER BY RANDOM() LIMIT ?", (count,))
    else:
        cursor.execute("SELECT object, definition FROM flashcards WHERE category=? ORDER BY RANDOM() LIMIT ?", (category, count))
    
    cards = cursor.fetchall()
    conn.close()
    
    if not cards:
        return {"question": "Danh mục này không có đủ dữ liệu thẻ.", "context": ""}

    context_str = "\n".join([f"- {c[0]}: {c[1]}" for c in cards])
    
    client = get_ai_client()
    if not client: 
        return {"question": "Lỗi: API Key chưa đúng hoặc chưa cấu hình.", "context": ""}

    prompt = f"""
    Dựa trên các kiến thức sau:
    {context_str}
    Hãy đặt MỘT câu hỏi kiểm tra hoặc tình huống thực tế ngắn gọn để tôi trả lời.
    """
    
    try:
        response = client.models.generate_content(model='gemini-2.0-flash', contents=prompt)
        # Trả về cả câu hỏi VÀ context để JS lưu lại
        return {"question": response.text, "context": context_str}
    except Exception as e:
        return {"question": f"Lỗi kết nối AI: {str(e)}", "context": ""}

@eel.expose
def get_ai_feedback_py(user_answer, context_text):
    """
    Nhận context_text từ Client gửi lên thay vì dùng biến global
    """
    client = get_ai_client()
    if not client: return "Lỗi: API Key chưa đúng."

    prompt = f"""
    Kiến thức gốc: {context_text}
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
    set_key(".env", "GEMINI_API_KEY", api_key)
    os.environ["GEMINI_API_KEY"] = api_key
    return True

if __name__ == '__main__':
    eel.init('web')
    try:
        eel.start('index.html', size=(1100, 850))
    except (SystemExit, MemoryError, KeyboardInterrupt):
        print("Ứng dụng đã đóng.")