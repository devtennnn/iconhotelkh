// ICON Hotel room list (from the front-desk price sheet)
const LAYOUT = [
  { name: '2 Beds View', price: 30, capacity: 4,
    rooms: '103 106 108 203 205 206 208 303 306 308 503 506 508 603 606 608 703 706 707 708 803 806 808 901 906' },
  { name: '2 Beds No View', price: 25, capacity: 4,
    rooms: '105 107 207 305 307 505 507 605 607 705 805 807 902 903 905' },
  { name: '1 Bed View', price: 25, capacity: 2,
    rooms: '101 102 110 201 202 210 301 302 310 501 502 510 601 602 610 701 702 710 801 802 810 908' },
  { name: '1 Bed No View', price: 20, capacity: 2,
    rooms: '109 209 309 509 609 709 809' },
];

// Replaces ALL room types and rooms. Caller must make sure no reservations exist, and run this inside tx().
async function applyLayout(db) {
  await db.exec('DELETE FROM rooms');
  await db.exec('DELETE FROM room_types');
  for (const ty of LAYOUT) {
    const id = await db.insert('INSERT INTO room_types(name,price,capacity) VALUES(?,?,?)', ty.name, ty.price, ty.capacity);
    for (const n of ty.rooms.split(' ')) await db.insert('INSERT INTO rooms(number,floor,type_id) VALUES(?,?,?)', n, Math.floor(Number(n) / 100), id);
  }
}
module.exports = { applyLayout, LAYOUT };
