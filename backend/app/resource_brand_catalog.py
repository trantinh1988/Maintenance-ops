"""
Thư viện hãng theo hệ thống đang dùng trong ứng dụng.
Khóa là mã system_types (đã bỏ dấu, chữ thường).
"""

CAMERA = [
    'Avigilon', 'Axis', 'Bosch', 'CP Plus', 'Dahua', 'Ezviz', 'FLIR', 'Geovision',
    'Hanwha', 'Hikvision', 'Honeywell', 'IDIS', 'Imou', 'KBVision', 'Lilin',
    'Milesight', 'Panasonic', 'Pelco', 'Provision-ISR', 'Reolink', 'Samsung',
    'Tiandy', 'TP-Link', 'TVT', 'Uniview', 'Vivotek', 'ZKTeco',
]

ACCESS_CONTROL = [
    'Anviz', 'Bosch', 'Comelit', 'Dahua', 'Dormakaba', 'HID', 'Hikvision',
    'Honeywell', 'Idemia', 'Invixium', 'Nedap', 'Paxton', 'Rosslare', 'Suprema',
    'TDSi', 'ZKTeco',
]

FIRE_ALARM = [
    'Bosch', 'Detectomat', 'Edwards', 'Esser', 'Fike', 'Gent', 'GST', 'Hochiki',
    'Honeywell', 'Kentec', 'Mircom', 'Nittan', 'Notifier', 'Securiton', 'Siemens',
    'Simplex', 'System Sensor', 'UTC', 'Zeta',
]

AUDIO = [
    'Apart', 'Bosch', 'Bose', 'BXB', 'Cloud', 'Dynacord', 'Electro-Voice', 'ITC',
    'JBL', 'Optimus', 'Paso', 'Penton', 'RCF', 'TOA', 'Yamaha',
]

CAR_PARKING = [
    'Amano', 'CAME', 'Designa', 'FAAC', 'Hikvision', 'HUB Parking', 'Magnetic',
    'Nedap', 'ParkHelp', 'Scheidt & Bachmann', 'SKIDATA', 'TIBA', 'ZKTeco',
]

INTRUSION = [
    'Ajax', 'Bosch', 'DSC', 'Eldes', 'Honeywell', 'Jablotron', 'Paradox',
    'Pyronix', 'Risco', 'Satel', 'Siemens', 'Texecom', 'Visonic',
]

# Cổng từ: cổng từ an ninh siêu thị (EAS) và cổng dò kim loại.
EAS_GATE = [
    'AM', 'CEIA', 'Checkpoint', 'Cross Point', 'Detex', 'Garrett', 'Gateway',
    'Nedap', 'Rapiscan', 'Sensormatic',
]

BARRIER = [
    'Automatic Systems', 'Beninca', 'BFT', 'CAME', 'DEA', 'FAAC', 'Genius',
    'Magnetic', 'Nice', 'Roger', 'ZKTeco',
]

AUTO_DOOR = [
    'ASSA ABLOY', 'Besam', 'CAME', 'Dorma', 'Dormakaba', 'FAAC', 'GEZE',
    'Gilgen', 'Horton', 'Label', 'Manusa', 'Nabco', 'Record', 'Tormax',
]

PCCC = [
    'Dräger', 'Ebara', 'Eversafe', 'Gloria', 'Grundfos', 'Hochiki', 'Kidde',
    'Minimax', 'NAFFCO', 'Pentax', 'SRI', 'Tyco', 'Victaulic', 'Viking',
    'Wilo', 'Wormald',
]

# code hệ thống (fold) -> danh sách hãng
BRANDS_BY_CODE = {
    'camera': CAMERA,
    'access_control': ACCESS_CONTROL,
    'audio': AUDIO,
    'fire_alarm': FIRE_ALARM,
    'car_parking': CAR_PARKING,
    'cdn': INTRUSION,
    'ct': EAS_GATE,
    'barrier': BARRIER,
    'auto': AUTO_DOOR,
    'pccc': PCCC,
}

# tên hệ thống (fold) -> cùng thư viện, phòng khi mã khác tên
BRANDS_BY_NAME = {
    'camera': CAMERA,
    'access control': ACCESS_CONTROL,
    'am thanh': AUDIO,
    'bao chay': FIRE_ALARM,
    'car parking': CAR_PARKING,
    'chong dot nhap': INTRUSION,
    'cong tu': EAS_GATE,
    'he thong barrier': BARRIER,
    'barrier': BARRIER,
    'he thong cua tu dong': AUTO_DOOR,
    'cua tu dong': AUTO_DOOR,
    'pccc': PCCC,
}
