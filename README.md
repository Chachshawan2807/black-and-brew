# ☕ BLACK-AND-BREW ERP

> เว็บแอปจัดการร้าน **BLACK AND BREW** ตารางงาน คลังสินค้า ออเดอร์เมล็ด และการซ่อมบำรุง อยู่ในที่เดียว เปิดจากมือถือหรือแท็บเล็ตในร้านได้ทันที

| | |
| --- | --- |
| **เวอร์ชัน** | 9.4 |
| **ภาษา** | ไทย |
| **การเข้าใช้** | PIN 6 หลัก |
| **ติดตั้งแอป** | รองรับ PWA เพิ่มไปหน้าจอโฮมได้ |

---

## 🗂️ เมนูในแอป

| | หน้า | ทำอะไร |
| --- | --- | --- |
| 🏠 | **หน้าหลัก** | สรุปกะวันนี้–พรุ่งนี้ ว่าใครอยู่หน้าร้าน รายการที่ต้องสั่งซื้อ/รายการซ่อมบำรุงที่ต้องทำ |
| ✅ | **งาน** | บอร์ดงานประจำวัน งานที่ derive จาก schedule/inventory/maintenance/bean orders และงาน manual |
| 📅 | **ตารางงาน** | จัดตารางการทำงาน วันหยุด วันลา ดึงวันหยุดนักขัตฤกษ์อัตโนมัติ |
| 📦 | **คลังสินค้า** | แก้ไขข้อมูลสต็อก บันทึกอัตโนมัติ ยกเลิก/ทำซ้ำได้ |
| 📋 | **ตรวจนับคลังสินค้า** | นับสต็อกจริงเท่านั้น |
| ☕ | **ออเดอร์เมล็ดกาแฟ** | สร้างออเดอร์ อัปโหลดสลิป ติดตามการชำระเงินและจัดส่ง |
| 📈 | **รายงานความแม่นยำ** | คะแนนความแม่นยำจากรายการที่นับตัวเลขจริง |
| 📊 | **แดชบอร์ดพนักงาน** | ดูภาพรวมเวลาทำงานของพนักงาน |
| 🚚 | **เบิกของสาขา 2** | เบิกหลายรายการในครั้งเดียว สต็อกอัปเดตทันที |
| 🔧 | **บันทึกการซ่อม** | บันทึกประวัติการซ่อมบำรุง |
| ⚙️ | **ตั้งค่า** | ประวัติเข้าใช้ ลายนิ้วมือ/ใบหน้า การแจ้งเตือน |

---

### 🔐 ความปลอดภัย

| ฟีเจอร์ | รายละเอียด |
| --- | --- |
| 🔢 PIN | 6 หลัก |
| 👆 Passkeys | ลงทะเบียนหลังใส่ PIN ครั้งแรก เข้าครั้งถัดไปเร็วขึ้นด้วยการแสกนใบหน้าหรือนิ้วมือ |
| 🔔 Web Push | แจ้งเตือนสต็อก ตารางงานประจำวัน การรับเข้า-นำออก สินค้า และอื่นๆ |
| 📲 PWA | ติดตั้งบนหน้าจอโฮม ใช้ offline บางส่วนได้ |

---

## 🛠 เทคโนโลยีที่ใช้

เรียงตามความถี่การใช้งานในโปรเจกต์ (มาก → น้อย) · รายการเต็ม → [docs/architecture.md](docs/architecture.md)

![Next.js](https://img.shields.io/badge/Next.js-16.2.4-black?style=for-the-badge&logo=next.js&logoColor=white)
![React](https://img.shields.io/badge/React-19.2.4-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL-3FCF8E?style=for-the-badge&logo=supabase&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Zod](https://img.shields.io/badge/Zod-4-3E67B1?style=for-the-badge)

| เทคโนโลยี | หน้าที่ |
| --- | --- |
| **Next.js 16** | โครงสร้างแอป App Router, Server Actions, API routes, PWA |
| **React 19** | ส่วนติดต่อผู้ใช้ คอมโพเนนต์ และตารางแก้ไขออนไลน์ |
| **TypeScript 5** | ภาษาหลักของโปรเจกต์ ตรวจสอบชนิดข้อมูลทุกเลเยอร์ |
| **Supabase** | ฐานข้อมูล PostgreSQL ซิงก์เรียลไทม์ การจัดเก็บไฟล์ และ RLS |
| **Tailwind CSS 4** | ระบบสไตล์ เลย์เอาต์ และธีมสว่าง/มืด (`next-themes`) |
| **Zod** | ตรวจสอบข้อมูลนำเข้าใน Server Actions และ API routes |

## สำหรับนักพัฒนาและ AI agents

- ดัชนีเอกสารทั้งหมด (keepers, hubs, คำสั่ง lint/test/build): [docs/README.md](docs/README.md)
- กฎบังคับของ agent: [AGENTS.md](AGENTS.md) · คำศัพท์โปรเจกต์: [docs/context.md](docs/context.md) · แผนที่ repo: [PROJECT_MAP.md](PROJECT_MAP.md)

## 📄 License

สงวนลิขสิทธิ์ ซอฟต์แวร์ภายในองค์กร **BLACK AND BREW** ห้ามนำไปใช้ แจกจ่าย หรือเผยแพร่โดยไม่ได้รับอนุญาต
