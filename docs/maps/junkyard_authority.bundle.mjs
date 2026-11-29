// 由 tools/junkyard-authority-bundle.mjs 產生（星廢垃圾場伺服器地圖權威資料，Claude B）。請勿手動修改。
// src/maps/junkyard/layout.ts
const PLAYER_RADIUS = .3;
const ZONES = [
	{
		id: "entry",
		name: "入口（來自星芽原野）",
		level: "—",
		x: 0,
		z: -118,
		r: 22,
		y: 0,
		color: "#7fd6ff"
	},
	{
		id: "hills",
		name: "廢棄山丘區",
		level: "Lv11～14",
		x: 66,
		z: -58,
		r: 62,
		y: 2,
		color: "#e8b04a"
	},
	{
		id: "recycle",
		name: "回收處理區",
		level: "Lv14～17",
		x: -72,
		z: -16,
		r: 48,
		y: 6,
		color: "#59c08a"
	},
	{
		id: "factory",
		name: "廢棄工廠區",
		level: "Lv17～19",
		x: -56,
		z: 74,
		r: 46,
		y: 14,
		color: "#e0704a"
	},
	{
		id: "core",
		name: "核心熔煉場（Boss）",
		level: "Lv20",
		x: 22,
		z: 108,
		r: 40,
		y: 20,
		color: "#ff4a3a"
	}
];
const PLATEAUS = [
	{
		id: "entry",
		x: 0,
		z: -120,
		hx: 17,
		hz: 17,
		round: 0,
		shape: "circle",
		y: 0,
		cliff: 9
	},
	{
		id: "recycle",
		x: -72,
		z: -18,
		hx: 38,
		hz: 34,
		round: 10,
		shape: "rect",
		y: 6,
		cliff: 3.2
	},
	{
		id: "factory",
		x: -58,
		z: 74,
		hx: 40,
		hz: 28,
		round: 9,
		shape: "rect",
		y: 14,
		cliff: 3.4
	},
	{
		id: "core",
		x: 22,
		z: 108,
		hx: 36,
		hz: 36,
		round: 0,
		shape: "circle",
		y: 20,
		cliff: 4
	}
];
const RAMPS = [
	{
		id: "R1",
		a: {
			x: -14,
			z: -34,
			y: 0
		},
		b: {
			x: -37,
			z: -27,
			y: 6
		},
		w: 8,
		kind: "earth"
	},
	{
		id: "R2",
		a: {
			x: -52,
			z: -78,
			y: 0
		},
		b: {
			x: -60,
			z: -55,
			y: 6
		},
		w: 6.5,
		kind: "earth"
	},
	{
		id: "R3",
		a: {
			x: -26,
			z: 90,
			y: 14
		},
		b: {
			x: -4,
			z: 100,
			y: 20
		},
		w: 7,
		kind: "metal"
	}
];
const DECKS = [
	{
		id: "B1",
		a: {
			x: -60,
			z: 13,
			y: 6
		},
		b: {
			x: -60,
			z: 46,
			y: 14
		},
		w: 6,
		kind: "bridge",
		rails: true
	},
	{
		id: "S1",
		a: {
			x: -103,
			z: -46,
			y: 6
		},
		b: {
			x: -103,
			z: -38,
			y: 10
		},
		w: 4,
		kind: "stairs",
		rails: true
	},
	{
		id: "W1",
		a: {
			x: -103,
			z: -38,
			y: 10
		},
		b: {
			x: -103,
			z: 0,
			y: 10
		},
		w: 4,
		kind: "walkway",
		rails: true
	},
	{
		id: "S2",
		a: {
			x: -103,
			z: 0,
			y: 10
		},
		b: {
			x: -103,
			z: 8,
			y: 6
		},
		w: 4,
		kind: "stairs",
		rails: true
	},
	{
		id: "S3",
		a: {
			x: -60,
			z: 76,
			y: 14
		},
		b: {
			x: -60,
			z: 83,
			y: 17.5
		},
		w: 4.5,
		kind: "stairs",
		rails: true
	},
	{
		id: "P1",
		a: {
			x: -60,
			z: 83,
			y: 17.5
		},
		b: {
			x: -60,
			z: 97,
			y: 17.5
		},
		w: 16,
		kind: "platform",
		rails: true
	}
];
const BASINS = [{
	id: "canal",
	pts: [
		{
			x: -132,
			z: 30
		},
		{
			x: -96,
			z: 32
		},
		{
			x: -60,
			z: 30
		},
		{
			x: -28,
			z: 34
		},
		{
			x: -8,
			z: 22
		},
		{
			x: 8,
			z: 18
		}
	],
	r: 7,
	bottom: -3.2,
	water: -1.4
}, {
	id: "pond",
	pts: [{
		x: 16,
		z: 18
	}],
	r: 13,
	bottom: -3,
	water: -1.2
}];
const MOUNDS = [
	{
		x: 52,
		z: -88,
		h: 3,
		s: 16,
		kind: "hill"
	},
	{
		x: 86,
		z: -72,
		h: 4.5,
		s: 14,
		kind: "hill"
	},
	{
		x: 92,
		z: -30,
		h: 3.5,
		s: 16,
		kind: "hill"
	},
	{
		x: 58,
		z: -40,
		h: 2.2,
		s: 12,
		kind: "hill"
	},
	{
		x: 30,
		z: -60,
		h: 1.4,
		s: 10,
		kind: "hill"
	},
	{
		x: 74,
		z: -100,
		h: 12,
		s: 6.5,
		kind: "junk"
	},
	{
		x: 108,
		z: -88,
		h: 16,
		s: 8,
		kind: "junk"
	},
	{
		x: 116,
		z: -50,
		h: 13,
		s: 7,
		kind: "junk"
	},
	{
		x: 72,
		z: -56,
		h: 9,
		s: 5.2,
		kind: "junk"
	},
	{
		x: 40,
		z: -18,
		h: 10,
		s: 6,
		kind: "junk"
	},
	{
		x: 100,
		z: 4,
		h: 14,
		s: 8,
		kind: "junk"
	},
	{
		x: 62,
		z: 14,
		h: 11,
		s: 7,
		kind: "junk"
	},
	{
		x: -24,
		z: -114,
		h: 10,
		s: 5.5,
		kind: "junk"
	},
	{
		x: 26,
		z: -118,
		h: 9,
		s: 5,
		kind: "junk"
	},
	{
		x: 109,
		z: -62,
		h: 12,
		s: 6,
		kind: "junk"
	},
	{
		x: -18,
		z: -2,
		h: 8,
		s: 5.5,
		kind: "junk"
	},
	{
		x: 44,
		z: 40,
		h: 12,
		s: 7.5,
		kind: "junk"
	},
	{
		x: -16,
		z: -96,
		h: 9,
		s: 6,
		kind: "junk"
	},
	{
		x: 26,
		z: -100,
		h: 7,
		s: 5,
		kind: "junk"
	},
	{
		x: -140,
		z: -140,
		h: 34,
		s: 22,
		kind: "junk"
	},
	{
		x: -60,
		z: -150,
		h: 30,
		s: 20,
		kind: "junk"
	},
	{
		x: 40,
		z: -152,
		h: 30,
		s: 20,
		kind: "junk"
	},
	{
		x: 130,
		z: -136,
		h: 36,
		s: 22,
		kind: "junk"
	},
	{
		x: 152,
		z: -60,
		h: 34,
		s: 20,
		kind: "junk"
	},
	{
		x: 150,
		z: 30,
		h: 38,
		s: 22,
		kind: "junk"
	},
	{
		x: 120,
		z: 110,
		h: 36,
		s: 24,
		kind: "junk"
	},
	{
		x: 70,
		z: 152,
		h: 40,
		s: 22,
		kind: "junk"
	},
	{
		x: -30,
		z: 150,
		h: 36,
		s: 22,
		kind: "junk"
	},
	{
		x: -120,
		z: 140,
		h: 38,
		s: 24,
		kind: "junk"
	},
	{
		x: -152,
		z: 60,
		h: 34,
		s: 20,
		kind: "junk"
	},
	{
		x: -152,
		z: -40,
		h: 32,
		s: 20,
		kind: "junk"
	},
	{
		x: 84,
		z: 64,
		h: 22,
		s: 14,
		kind: "junk"
	}
];
const rp = (id, label, x, z) => ({
	id,
	label,
	x,
	z
});
const MAIN_ROUTE = [
	rp("E0", "入口抵達點", 0, -124),
	rp("E1", "入口廣場北側", 0, -106),
	rp("H0", "岔路口", 6, -82),
	rp("H1", "廢棄山丘：史萊姆窪地", 44, -86),
	rp("H2", "廢棄山丘：機兵廢料場", 82, -78),
	rp("H3", "廢棄山丘：獵犬丘陵", 88, -30),
	rp("H4", "機械巨像遺骸前", 100, -34),
	rp("H5", "山丘北路", 70, -20),
	rp("H6", "山丘西緣", 46, -38),
	rp("C0", "中央窪地", 20, -40),
	rp("C1", "回收區坡道下", -12, -36),
	rp("R0", "回收區坡道上", -40, -26),
	rp("R1", "回收處理：無人機回收場", -58, -26),
	rp("R2", "回收處理：吊車下", -74, -40),
	rp("R3", "高架步道階梯下", -100, -50),
	rp("R3b", "高架步道南階梯", -103, -48),
	rp("R4", "高架步道", -103, -18),
	rp("R5", "高架步道北階梯下", -103, 11),
	rp("R6", "回收處理：巨人廢鐵場", -78, 8),
	rp("R7", "大橋南端", -60, 8),
	rp("F0", "大橋北端", -60, 52),
	rp("F1", "廢棄工廠：熔爐廣場", -60, 70),
	rp("F1s", "平台階梯下", -60, 75),
	rp("F1t", "平台階梯上", -60, 84),
	rp("F2", "熔爐上方平台", -55, 88),
	rp("F2t", "平台階梯上（回程）", -60, 84),
	rp("F3", "平台階梯下（回程）", -60, 72),
	rp("F4", "廢棄工廠：鐮螂機庫", -76, 70),
	rp("F5", "工廠東側", -40, 74),
	rp("F6", "熔煉場坡道下", -30, 86),
	rp("K0", "熔煉場坡道上", -2, 101),
	rp("K1", "核心熔煉場：戰鬥廣場", 20, 104)
];
/** Boss 戰鬥廣場（完全平坦，可多人同時挑戰） */
const ARENA = {
	x: 22,
	z: 104,
	r: 24,
	y: 20
};
/** 中央魔法機械反應爐（戰鬥廣場北側，不可走） */
const REACTOR = {
	x: 22,
	z: 128,
	r: 7.5,
	y: 20,
	h: 26
};
const SPAWNS = [
	{
		id: "S08a",
		monster: "M008",
		name: "垃圾史萊姆",
		level: [11, 13],
		element: "地",
		zone: "hills",
		x: 44,
		z: -90,
		r: 14,
		leash: 24,
		cap: 8,
		ai: "aggressive",
		aggroR: 9
	},
	{
		id: "S08b",
		monster: "M008",
		name: "垃圾史萊姆",
		level: [11, 13],
		element: "地",
		zone: "hills",
		x: 22,
		z: -70,
		r: 10,
		leash: 20,
		cap: 5,
		ai: "aggressive",
		aggroR: 9
	},
	{
		id: "S09a",
		monster: "M009",
		name: "鐵罐機兵",
		level: [12, 14],
		element: "地",
		zone: "hills",
		x: 84,
		z: -78,
		r: 14,
		leash: 24,
		cap: 7,
		ai: "aggressive",
		aggroR: 10
	},
	{
		id: "S10a",
		monster: "M010",
		name: "廢材獵犬",
		level: [13, 15],
		element: "地・毒",
		zone: "hills",
		x: 86,
		z: -32,
		r: 14,
		leash: 26,
		cap: 7,
		ai: "aggressive",
		aggroR: 12
	},
	{
		id: "S10b",
		monster: "M010",
		name: "廢材獵犬",
		level: [13, 15],
		element: "地・毒",
		zone: "hills",
		x: 66,
		z: -16,
		r: 9,
		leash: 20,
		cap: 4,
		ai: "aggressive",
		aggroR: 12
	},
	{
		id: "S11a",
		monster: "M011",
		name: "回收無人機",
		level: [14, 16],
		element: "雷",
		zone: "recycle",
		x: -58,
		z: -26,
		r: 12,
		leash: 24,
		cap: 9,
		ai: "aggressive",
		aggroR: 13
	},
	{
		id: "S11b",
		monster: "M011",
		name: "回收無人機",
		level: [14, 16],
		element: "雷",
		zone: "recycle",
		x: -90,
		z: -8,
		r: 8,
		leash: 18,
		cap: 5,
		ai: "aggressive",
		aggroR: 13
	},
	{
		id: "S12a",
		monster: "M012",
		name: "垃圾堆巨人",
		level: [16, 18],
		element: "地・毒",
		zone: "recycle",
		x: -72,
		z: 4,
		r: 10,
		leash: 20,
		cap: 4,
		ai: "aggressive",
		aggroR: 11
	},
	{
		id: "S13a",
		monster: "M013",
		name: "廢鐵鐮螂",
		level: [17, 19],
		element: "地・鋼",
		zone: "factory",
		x: -76,
		z: 70,
		r: 10,
		leash: 20,
		cap: 6,
		ai: "aggressive",
		aggroR: 12,
		elite: true
	},
	{
		id: "S13b",
		monster: "M013",
		name: "廢鐵鐮螂",
		level: [17, 19],
		element: "地・鋼",
		zone: "factory",
		x: -38,
		z: 80,
		r: 9,
		leash: 18,
		cap: 4,
		ai: "aggressive",
		aggroR: 12,
		elite: true
	},
	{
		id: "S14",
		monster: "M014",
		name: "廢棄機甲王",
		level: [20, 20],
		element: "地・火",
		zone: "core",
		x: 22,
		z: 108,
		r: 4,
		leash: 23,
		cap: 1,
		ai: "aggressive",
		aggroR: 18,
		boss: true
	}
];
/** 垃圾場入口傳送陣（南端）：踩入 → 回星芽原野北端（王冠遺跡後方）傳送門外側 */
const JUNKYARD_ENTRY_PORTAL = {
	id: "junkyard-entry",
	x: 0,
	z: -134,
	visualR: 3,
	triggerR: 2.4
};
/** 從星芽原野抵達垃圾場的位置（入口傳送陣北側 10 m，面向北） */
const JUNKYARD_ARRIVAL = {
	map: "junkyard",
	x: 0,
	z: -124,
	yaw: 0
};
/**
* 星芽原野北端傳送門（starsprout layout PORTAL＝(0, 82)、Y 17；Stage 6 P2 起保留給 Lv11～20 地圖、目前未開放）。
* 這裡只記錄提案資料；原野端的開放與觸發由 Claude A 的世界整合分支決定（本分支不修改原野）。
*/
const FIELD_NORTH_PORTAL_PROPOSAL = {
	id: "field-north",
	map: "starsprout",
	x: 0,
	z: 82,
	y: 17,
	triggerR: 2.4,
	to: JUNKYARD_ARRIVAL
};
/**
* 從垃圾場回到星芽原野時的抵達點：北端傳送門平台東側（Y 17 平地），面向南。
* Stage 8.8 修正：舊值 (0, 75) 在王冠遺跡戰鬥場（中心 (0,66)、半徑 12）裡面，也在 Boss 偵測範圍（10＋巡邏 3＝13 m）內，
* 一抵達就會被 Boss 追擊。改到 (5.5, 80.5)：距戰鬥場中心 15.5 m（Boss 威脅半徑 13 m 外）、距傳送門 5.7 m（armR 3.4、觸發半徑＋3 m 都在外，不會立刻又被傳回去），
* 伺服器權威 legal（地形可走、不在碰撞物內）且 6 個多人錯開位置全部合法（tests/unit/world-links.test.ts）。
*/
const FIELD_NORTH_ARRIVAL = {
	map: "starsprout",
	x: 5.5,
	z: 80.5,
	yaw: Math.PI
};
const CRANES = [
	{
		id: "crane1",
		x: -72,
		z: -47,
		y: 6,
		h: 22,
		arm: 16,
		swing: 1.1,
		speed: .11,
		phase: 0
	},
	{
		id: "crane2",
		x: -44,
		z: -6,
		y: 6,
		h: 18,
		arm: 13,
		swing: .9,
		speed: .14,
		phase: 2.1
	},
	{
		id: "crane3",
		x: 6,
		z: -60,
		y: 0,
		h: 16,
		arm: 12,
		swing: 1.4,
		speed: .09,
		phase: 4.2
	}
];
const CONVEYORS = [
	{
		id: "cv1",
		a: {
			x: -62,
			z: -44
		},
		b: {
			x: -40,
			z: -46
		},
		y: 6,
		lift: 1.5
	},
	{
		id: "cv2",
		a: {
			x: -96,
			z: 13
		},
		b: {
			x: -80,
			z: 13.5
		},
		y: 6,
		lift: 1.2
	},
	{
		id: "cv3",
		a: {
			x: -66,
			z: -9
		},
		b: {
			x: -47,
			z: 4
		},
		y: 6,
		lift: 1.4
	}
];
const FACTORIES = [
	{
		id: "fac1",
		x: -84,
		z: 90,
		hx: 11,
		hz: 9,
		h: 13,
		y: 14,
		rot: 0,
		broken: .35
	},
	{
		id: "fac2",
		x: -32,
		z: 60,
		hx: 8,
		hz: 7,
		h: 10,
		y: 14,
		rot: .2,
		broken: .6
	},
	{
		id: "fac3",
		x: -90,
		z: 54,
		hx: 7,
		hz: 8,
		h: 9,
		y: 14,
		rot: -.1,
		broken: .2
	},
	{
		id: "rec1",
		x: -86,
		z: -30,
		hx: 6,
		hz: 7,
		h: 8,
		y: 6,
		rot: 0,
		broken: .1
	}
];
/** 熔爐（橘紅光、火花）：工廠區 2 座 */
const FURNACES = [{
	id: "furnace1",
	x: -60,
	z: 90,
	y: 17.5,
	r: 3.2
}, {
	id: "furnace2",
	x: -70,
	z: 58,
	y: 14,
	r: 2.4
}];
/** 蒸氣排放口 */
const STEAM_VENTS = [
	{
		id: "v1",
		x: -86,
		z: -30,
		y: 14.2,
		zone: "recycle"
	},
	{
		id: "v2",
		x: -50,
		z: -38,
		y: 6,
		zone: "recycle"
	},
	{
		id: "v3",
		x: -86,
		z: 96,
		y: 27.2,
		zone: "factory"
	},
	{
		id: "v4",
		x: -33,
		z: 62,
		y: 24.2,
		zone: "factory"
	},
	{
		id: "v5",
		x: 8,
		z: 128,
		y: 31,
		zone: "core"
	},
	{
		id: "v6",
		x: 36,
		z: 128,
		y: 31,
		zone: "core"
	}
];
/** 機械巨像遺骸（概念圖左側的半埋巨大機器人頭；不可走） */
const COLOSSUS = {
	x: 108,
	z: -46,
	y: 0,
	r: 9,
	yaw: -2.3
};
/** 魔法能源管線（發光，從反應爐延伸到各區）；實際高度＝max(y, 地面＋3.4 m)，頭頂以上、不擋路，支架另有碰撞 */
const PIPES = [
	{
		id: "p1",
		pts: [
			{
				x: 14,
				z: 122,
				y: 23
			},
			{
				x: -12,
				z: 110,
				y: 22
			},
			{
				x: -30,
				z: 96,
				y: 17
			}
		],
		r: .55
	},
	{
		id: "p2",
		pts: [
			{
				x: -39.03,
				z: 54.5,
				y: 15.5
			},
			{
				x: -40,
				z: 50,
				y: 15.5
			},
			{
				x: -48,
				z: 26,
				y: 9
			},
			{
				x: -56,
				z: 4,
				y: 8.4
			}
		],
		r: .45
	},
	{
		id: "p3",
		pts: [
			{
				x: -36,
				z: -46,
				y: 7.4
			},
			{
				x: -12,
				z: -52,
				y: 2.4
			},
			{
				x: 14,
				z: -62,
				y: 2.2
			}
		],
		r: .4
	},
	{
		id: "p4",
		pts: [
			{
				x: 30,
				z: 124,
				y: 24
			},
			{
				x: 50,
				z: 114,
				y: 24
			},
			{
				x: 50,
				z: 96,
				y: 24
			}
		],
		r: .55
	}
];
/** 漂浮魔法水晶（緩慢上下；外觀用，不可走的小物件） */
const CRYSTALS = [
	{
		x: -12,
		z: -118,
		y: 1.2,
		s: 1.4,
		hue: "violet"
	},
	{
		x: 14,
		z: -114,
		y: 1.2,
		s: 1.1,
		hue: "pink"
	},
	{
		x: 60,
		z: -64,
		y: 1.4,
		s: 1.6,
		hue: "violet"
	},
	{
		x: 96,
		z: -56,
		y: 2.5,
		s: 1.3,
		hue: "pink"
	},
	{
		x: 24,
		z: 4,
		y: 1.2,
		s: 1.8,
		hue: "cyan"
	},
	{
		x: 2,
		z: 30,
		y: 1.2,
		s: 1.4,
		hue: "violet"
	},
	{
		x: -54,
		z: -6,
		y: 7.2,
		s: 1.2,
		hue: "cyan"
	},
	{
		x: -104,
		z: 40,
		y: 1.5,
		s: 1.5,
		hue: "violet"
	},
	{
		x: -44,
		z: 84,
		y: 15.2,
		s: 1.3,
		hue: "pink"
	},
	{
		x: 0,
		z: 118,
		y: 21.2,
		s: 1.7,
		hue: "violet"
	},
	{
		x: 44,
		z: 118,
		y: 21.2,
		s: 1.7,
		hue: "pink"
	},
	{
		x: 46,
		z: 92,
		y: 21.2,
		s: 1.2,
		hue: "cyan"
	}
];
// src/maps/junkyard/geom.ts
const smoothstep = (e0, e1, x) => {
	const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
	return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
/** 點到線段：距離與參數 t（未夾住） */
function segDist(px, pz, ax, az, bx, bz) {
	const vx = bx - ax;
	const vz = bz - az;
	const L2 = vx * vx + vz * vz || 1e-9;
	const t = ((px - ax) * vx + (pz - az) * vz) / L2;
	const tc = Math.min(1, Math.max(0, t));
	const dx = px - (ax + vx * tc);
	const dz = pz - (az + vz * tc);
	return {
		d: Math.hypot(dx, dz),
		t
	};
}
function polyDist(px, pz, pts) {
	if (pts.length === 1) return Math.hypot(px - pts[0].x, pz - pts[0].z);
	let best = 1e400;
	for (let i = 0; i + 1 < pts.length; i++) {
		const a = pts[i];
		const b = pts[i + 1];
		best = Math.min(best, segDist(px, pz, a.x, a.z, b.x, b.z).d);
	}
	return best;
}
/** 可重現的亂數（mulberry32） */
function rng(seed) {
	let a = seed >>> 0;
	return () => {
		a = a + 0x6d2b79f5 >>> 0;
		let t = a;
		t = Math.imul(t ^ t >>> 15, t | 1);
		t ^= t + Math.imul(t ^ t >>> 7, t | 61);
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}
// src/maps/junkyard/scatter.ts
/**
* 星廢垃圾場：重複垃圾物件與植被的擺放（純邏輯、可重現；不依賴 Babylon）。
*
* 規則（避免「走過木箱」「垃圾擋路」）：
* - 垃圾山上的垃圾：只放在不可走的陡坡（坡度 > 35°）或高處，不需要碰撞
* - 可走地面的碎屑：只放扁平小件（鐵板、齒輪、輪胎、石塊、彈簧），縮放 ≤ 0.9，可踩過
* - 高的物件（木箱、油桶、罐子、舊電視）集中成「垃圾堆」，每堆一個碰撞圓（buildColliders 會加入）
* - 全部避開主路線、坡道、橋、階梯、碰撞物、水面、Boss 戰鬥廣場、入口傳送陣
* - 依「串流分區」分組：玩家靠近時才建立該區的實例，遠離時釋放
*/
const FLAT = [
	"plate",
	"gear",
	"tire",
	"rock",
	"plate"
];
const TALL = [
	"crate",
	"barrel",
	"can",
	"crate",
	"barrel",
	"tire"
];
const ALL = [
	"can",
	"crate",
	"barrel",
	"tire",
	"gear",
	"plate",
	"rock",
	"gear",
	"plate",
	"can",
	"crate"
];
/** 串流分區：四大區域＋入口＋中央窪地 */
const STREAM_CELLS = [...ZONES.map((z) => ({
	id: z.id,
	x: z.x,
	z: z.z,
	r: z.r
})), {
	id: "central",
	x: 8,
	z: -14,
	r: 44
}];
function cellOf(x, z) {
	let best = STREAM_CELLS[0];
	let bd = 1e400;
	for (const c of STREAM_CELLS) {
		const d = Math.hypot(x - c.x, z - c.z) - c.r * .35;
		if (d < bd) {
			bd = d;
			best = c;
		}
	}
	return best.id;
}
const routeDist = (x, z) => polyDist(x, z, MAIN_ROUTE);
/**
* 2026-11-29 世界美術統一：一般垃圾尺寸上限（地標不在此列，豁免）
* - 道路／怪物區 12 m 內：單件最大尺寸 ≤ 角色身高 × 2（2.5 m）
* - 遠處：≤ 角色身高 × 3（3.75 m）
* JUNK_SIZE 為 s=1 時各類垃圾的最大邊長（junkKit 預製件量得，含輪胎外徑、鋼板長邊、管長）。
* SCATTER_OPTS.cap=false（網址 &junkcap=0）恢復舊尺寸（對照用）。
*/
const CHAR_HEIGHT = 1.25;
const JUNK_CAP_NEAR = CHAR_HEIGHT * 2;
const JUNK_CAP_FAR = CHAR_HEIGHT * 3;
const JUNK_SIZE = {
	can: 1,
	crate: 1.04,
	barrel: 1.15,
	tire: 1.39,
	gear: 1.2,
	plate: 1.6,
	tv: 1,
	pipe: 2.2,
	rock: 1.2,
	spring: .5,
	pallet: 1.2,
	cone: .6,
	coil: 1
};
const SCATTER_OPTS = { cap: true };
/** 道路（主路線中心線，扣除路面半寬 3.4 m）、坡道、橋或怪物出生區 12 m 內 */
function nearPlayArea(x, z) {
	const d = 12;
	if (routeDist(x, z) < 15.4) return true;
	for (const r of RAMPS) if (segDist(x, z, r.a.x, r.a.z, r.b.x, r.b.z).d < r.w / 2 + d) return true;
	for (const k of DECKS) if (segDist(x, z, k.a.x, k.a.z, k.b.x, k.b.z).d < k.w / 2 + d) return true;
	for (const sp of SPAWNS) if (Math.hypot(x - sp.x, z - sp.z) < sp.r + d) return true;
	return false;
}
/** 懸空容許：下坡側間隙 ≤ 物件尺寸的 18% */
const FLOAT_TOL = .18;
/** 物件底部（y）與周圍 8 方向、半徑 size/2 處最低地面的高度差（> 0 代表該側懸空） */
function downhillGap(h, x, z, y, size) {
	let minG = 1e400;
	for (let k = 0; k < 8; k++) {
		const a = k / 8 * Math.PI * 2;
		minG = Math.min(minG, h(x + Math.cos(a) * size * .5, z + Math.sin(a) * size * .5));
	}
	return y - minG;
}
function junkCap(type, x, z) {
	return (nearPlayArea(x, z) ? JUNK_CAP_NEAR : JUNK_CAP_FAR) / JUNK_SIZE[type];
}
/** 共同排除：路線、坡道、橋、水、戰鬥廣場、傳送陣、地圖邊緣 */
function excluded(x, z, pad, routePad = 3.4) {
	if (Math.abs(x) > 133 || Math.abs(z) > 133) return true;
	if (routeDist(x, z) < routePad + pad) return true;
	for (const d of DECKS) {
		const s = segDist(x, z, d.a.x, d.a.z, d.b.x, d.b.z);
		if (s.t > -.15 && s.t < 1.15 && s.d < d.w / 2 + 1.6 + pad) return true;
	}
	for (const r of RAMPS) if (segDist(x, z, r.a.x, r.a.z, r.b.x, r.b.z).d < r.w / 2 + 1.2 + pad) return true;
	for (const b of BASINS) if (polyDist(x, z, b.pts) < b.r + 1 + pad) return true;
	if (Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + 1.5 + pad) return true;
	if (Math.hypot(x - REACTOR.x, z - REACTOR.z) < REACTOR.r + 3 + pad) return true;
	if (Math.hypot(x - JUNKYARD_ENTRY_PORTAL.x, z - JUNKYARD_ENTRY_PORTAL.z) < 8 + pad) return true;
	return false;
}
function slopeAt(h, x, z) {
	const e = .6;
	const dx = (h(x + e, z) - h(x - e, z)) / (2 * e);
	const dz = (h(x, z + e) - h(x, z - e)) / (2 * e);
	return Math.hypot(dx, dz);
}
const TINTS = [
	[
		1,
		1,
		1
	],
	[
		1.05,
		.92,
		.85
	],
	[
		.9,
		1,
		1.05
	],
	[
		1.1,
		1,
		.8
	],
	[
		.85,
		.95,
		.85
	],
	[
		1.08,
		.86,
		.95
	]
];
/**
* 擺放全部垃圾與植被。
* @param h 地形高度（groundHeight）
* @param blocked 碰撞物檢查（固定碰撞物；不含垃圾堆本身）
* @param surface 貼地高度（選填）：只影響物件的 y 與懸空檢查，不影響擺放位置與件數判斷（垃圾堆碰撞不變）
*/
function scatterAll(h, blocked, tier, surface) {
	/** 物件實際貼地用的高度：預設＝h；遊戲端傳入「地形網格的三角面高度」（比解析高度更準，山頂不會浮空） */
	const hs = surface ?? h;
	const junk = /* @__PURE__ */ new Map();
	const tufts = /* @__PURE__ */ new Map();
	const flowers = /* @__PURE__ */ new Map();
	const counts = {
		mound: 0,
		debris: 0,
		pileItems: 0,
		tufts: 0,
		flowers: 0,
		props: 0,
		floatRemoved: 0
	};
	const push = (type, inst) => {
		const cell = cellOf(inst.x, inst.z);
		let m = junk.get(cell);
		if (!m) {
			m = /* @__PURE__ */ new Map();
			junk.set(cell, m);
		}
		let a = m.get(type);
		if (!a) {
			a = [];
			m.set(type, a);
		}
		a.push(inst);
	};
	const MAX_TAN = Math.tan(35 * Math.PI / 180);
	const r1 = rng(20261128);
	for (const m of MOUNDS) {
		if (m.kind !== "junk") continue;
		const n = Math.round(m.h * m.s * .42 * tier.mound);
		for (let i = 0; i < n; i++) {
			const a = r1() * Math.PI * 2;
			const rr = Math.sqrt(r1()) * m.s * 2.1;
			const x = m.x + Math.cos(a) * rr;
			const z = m.z + Math.sin(a) * rr;
			if (Math.abs(x) > 148 || Math.abs(z) > 148) continue;
			if (excluded(x, z, .5, 4)) continue;
			const gh = m.h * Math.exp(-(rr * rr) / (2 * m.s * m.s));
			if (slopeAt(h, x, z) <= MAX_TAN * 1.02 && gh < 2.5) continue;
			if (blocked(x, z, .8)) continue;
			const big = (m.h > 20 ? 1.9 : 1.25) / Math.sqrt(Math.max(.5, tier.mound));
			const s0 = (1 + r1() * 1.8) * big;
			const type = ALL[Math.floor(r1() * ALL.length)];
			let s = SCATTER_OPTS.cap ? Math.min(s0, junkCap(type, x, z)) : s0;
			if (SCATTER_OPTS.cap) for (let k = 0; k < 6 && s * JUNK_SIZE[type] > .8 && blocked(x, z, s * JUNK_SIZE[type] * .45); k++) s *= .82;
			const g0 = hs(x, z);
			let y = g0 - (SCATTER_OPTS.cap ? s * JUNK_SIZE[type] * (.12 + .36 * Math.min(slopeAt(h, x, z), 2)) : .15 * s);
			let keep = true;
			if (SCATTER_OPTS.cap) {
				for (let k = 0; k < 8 && downhillGap(hs, x, z, y, s * JUNK_SIZE[type]) > .18 * s * JUNK_SIZE[type]; k++) {
					const size = s * JUNK_SIZE[type];
					if (g0 - y < .5 * size - 1e-6) y = Math.max(g0 - .5 * size, y - .12 * size);
					else if (size > .9) {
						s *= .8;
						y = g0 - .5 * s * JUNK_SIZE[type];
					} else break;
				}
				keep = downhillGap(hs, x, z, y, s * JUNK_SIZE[type]) <= FLOAT_TOL * s * JUNK_SIZE[type];
			}
			const rx = (r1() - .5) * 1.2;
			const ry = r1() * Math.PI * 2;
			const rz = (r1() - .5) * 1.2;
			const c = TINTS[Math.floor(r1() * TINTS.length)];
			if (!keep) {
				counts.floatRemoved++;
				continue;
			}
			push(type, {
				x,
				y,
				z,
				rx,
				ry,
				rz,
				s,
				c
			});
			counts.mound++;
		}
	}
	const r2 = rng(777);
	let tries = 0;
	while (counts.debris < tier.debris && tries++ < tier.debris * 30) {
		const x = (r2() * 2 - 1) * 130;
		const z = (r2() * 2 - 1) * 130;
		if (excluded(x, z, 0, 2)) continue;
		if (slopeAt(h, x, z) > MAX_TAN * .9) continue;
		if (blocked(x, z, .6)) continue;
		const s = .45 + r2() * .45;
		push(FLAT[Math.floor(r2() * FLAT.length)], {
			x,
			y: hs(x, z) - .03,
			z,
			rx: (r2() - .5) * .25,
			ry: r2() * Math.PI * 2,
			rz: (r2() - .5) * .25,
			s,
			c: TINTS[Math.floor(r2() * TINTS.length)],
			small: true
		});
		counts.debris++;
	}
	const piles = [];
	const PILE_COUNTS = {
		entry: 4,
		hills: 16,
		central: 9,
		recycle: 12,
		factory: 10,
		core: 4
	};
	const r3 = rng(4242);
	for (const cell of STREAM_CELLS) {
		const want = PILE_COUNTS[cell.id] ?? 0;
		let made = 0;
		let t = 0;
		while (made < want && t++ < 600) {
			const a = r3() * Math.PI * 2;
			const rr = Math.sqrt(r3()) * cell.r;
			const x = cell.x + Math.cos(a) * rr;
			const z = cell.z + Math.sin(a) * rr;
			if (cellOf(x, z) !== cell.id) continue;
			const pr = 1.3 + r3() * 1.1;
			if (excluded(x, z, pr + .6, 3.6)) continue;
			if (blocked(x, z, pr + .8)) continue;
			if (SPAWNS.some((s) => Math.hypot(x - s.x, z - s.z) < s.r + pr + 1)) continue;
			if (piles.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + pr + 3)) continue;
			if (slopeAt(h, x, z) > .35) continue;
			const items = [];
			const n = 4 + Math.floor(r3() * 5);
			for (let i = 0; i < n; i++) {
				const ia = r3() * Math.PI * 2;
				const ir = r3() * pr * .75;
				const ix = x + Math.cos(ia) * ir;
				const iz = z + Math.sin(ia) * ir;
				const type = TALL[Math.floor(r3() * TALL.length)];
				const s = .75 + r3() * .5;
				const stack = ir < pr * .3 && i > 0 ? .85 * s : 0;
				const inst = {
					x: ix,
					y: hs(ix, iz) + stack - .04,
					z: iz,
					rx: (r3() - .5) * .18,
					ry: r3() * Math.PI * 2,
					rz: (r3() - .5) * .18,
					s,
					c: TINTS[Math.floor(r3() * TINTS.length)]
				};
				if (SCATTER_OPTS.cap && stack === 0) {
					const size = s * JUNK_SIZE[type];
					if (downhillGap(hs, ix, iz, inst.y, size) > .18 * size) inst.y = hs(ix, iz) - .3 * size;
					if (downhillGap(hs, ix, iz, inst.y, size) > .18 * size) {
						counts.floatRemoved++;
						continue;
					}
				}
				items.push({
					type,
					inst
				});
			}
			piles.push({
				id: `pile-${cell.id}-${made}`,
				x,
				z,
				r: pr,
				items
			});
			for (const it of items) push(it.type, it.inst);
			counts.pileItems += items.length;
			made++;
		}
	}
	const r4 = rng(9001);
	const addVeg = (map, inst) => {
		const cell = cellOf(inst.x, inst.z);
		let a = map.get(cell);
		if (!a) {
			a = [];
			map.set(cell, a);
		}
		a.push(inst);
	};
	const vegOk = (x, z) => {
		if (excluded(x, z, 0, 2.2)) return false;
		const y = h(x, z);
		if (y > 12) return false;
		if (y > 5 && y < 7 && Math.abs(x + 72) < 36 && Math.abs(z + 18) < 32) return r4() < .18;
		if (slopeAt(h, x, z) > MAX_TAN) return false;
		return !blocked(x, z, .3);
	};
	tries = 0;
	while (counts.tufts < tier.tufts && tries++ < tier.tufts * 20) {
		const cx = (r4() * 2 - 1) * 128;
		const cz = (r4() * 2 - 1) * 128;
		if (!vegOk(cx, cz)) continue;
		const k = 3 + Math.floor(r4() * 6);
		for (let i = 0; i < k && counts.tufts < tier.tufts; i++) {
			const x = cx + (r4() - .5) * 4;
			const z = cz + (r4() - .5) * 4;
			if (!vegOk(x, z)) continue;
			addVeg(tufts, {
				x,
				y: hs(x, z) - .02,
				z,
				rx: 0,
				ry: r4() * Math.PI,
				rz: 0,
				s: .6 + r4() * .7,
				c: [
					.85 + r4() * .3,
					.9 + r4() * .2,
					.8 + r4() * .2
				]
			});
			counts.tufts++;
		}
	}
	const FLOWER = [
		[
			1,
			.85,
			.35
		],
		[
			1,
			.6,
			.75
		],
		[
			.75,
			.6,
			1
		],
		[
			1,
			1,
			.95
		],
		[
			.55,
			.8,
			1
		]
	];
	tries = 0;
	while (counts.flowers < tier.flowers && tries++ < tier.flowers * 30) {
		const x = (r4() * 2 - 1) * 128;
		const z = (r4() * 2 - 1) * 128;
		if (!vegOk(x, z)) continue;
		addVeg(flowers, {
			x,
			y: hs(x, z) + .02,
			z,
			rx: 0,
			ry: r4() * Math.PI * 2,
			rz: 0,
			s: .7 + r4() * .6,
			c: FLOWER[Math.floor(r4() * FLOWER.length)]
		});
		counts.flowers++;
	}
	const r5 = rng(31337);
	const wantProps = tier.props ?? 0;
	const PROP_SETS = {
		recycle: [
			"pallet",
			"pallet",
			"coil",
			"cone",
			"pallet"
		],
		factory: [
			"pallet",
			"coil",
			"cone",
			"coil",
			"pallet"
		],
		core: [
			"cone",
			"cone",
			"coil"
		]
	};
	const tops = PLATEAUS.filter((p) => PROP_SETS[p.id]);
	tries = 0;
	while (counts.props < wantProps && tries++ < wantProps * 40) {
		const p = tops[Math.floor(r5() * tops.length)];
		const cx = p.x + (r5() * 2 - 1) * p.hx;
		const cz = p.z + (r5() * 2 - 1) * p.hz;
		const propOk = (x, z, pad) => {
			if (plateauSdf(p, x, z) < 2.5 + pad) return false;
			if (Math.abs(h(x, z) - p.y) > .06) return false;
			if (excluded(x, z, pad, 3)) return false;
			if (SPAWNS.some((sp) => Math.hypot(x - sp.x, z - sp.z) < sp.r + 1 + pad)) return false;
			if (piles.some((pl) => Math.hypot(x - pl.x, z - pl.z) < pl.r + 1.2 + pad)) return false;
			return !blocked(x, z, .6 + pad);
		};
		if (!propOk(cx, cz, .8)) continue;
		const set = PROP_SETS[p.id];
		const type = set[Math.floor(r5() * set.length)];
		const baseYaw = r5() * Math.PI * 2;
		if (type === "cone") {
			const n = 3 + Math.floor(r5() * 3);
			for (let i = 0; i < n && counts.props < wantProps; i++) {
				const x = cx + Math.cos(baseYaw) * i * 1.1;
				const z = cz + Math.sin(baseYaw) * i * 1.1;
				if (!propOk(x, z, .2)) break;
				push("cone", {
					x,
					y: hs(x, z) - .01,
					z,
					rx: 0,
					ry: r5() * Math.PI,
					rz: 0,
					s: .9 + r5() * .2,
					c: [
						1,
						1,
						1
					],
					small: true
				});
				counts.props++;
			}
		} else if (type === "pallet") {
			const n = 1 + Math.floor(r5() * 3);
			for (let i = 0; i < n && counts.props < wantProps; i++) {
				push("pallet", {
					x: cx + (r5() - .5) * .12,
					y: hs(cx, cz) - .01 + i * .21,
					z: cz + (r5() - .5) * .12,
					rx: 0,
					ry: baseYaw + (r5() - .5) * .25,
					rz: 0,
					s: 1,
					c: TINTS[Math.floor(r5() * 3)],
					small: true
				});
				counts.props++;
			}
		} else {
			push("coil", {
				x: cx,
				y: hs(cx, cz) - .01,
				z: cz,
				rx: 0,
				ry: baseYaw,
				rz: 0,
				s: .9 + r5() * .4,
				c: TINTS[Math.floor(r5() * TINTS.length)],
				small: true
			});
			counts.props++;
		}
	}
	return {
		junk,
		tufts,
		flowers,
		piles,
		counts
	};
}
/** 高台形狀距離（內部為正；與 terrain.plateauInside 相同公式，這裡另寫一份避免循環引用） */
function plateauSdf(p, x, z) {
	if (p.shape === "circle") return p.hx - Math.hypot(x - p.x, z - p.z);
	const qx = Math.abs(x - p.x) - (p.hx - p.round);
	const qz = Math.abs(z - p.z) - (p.hz - p.round);
	return -(Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - p.round);
}
/** V2 高台道具碰撞：棧板與電纜捲盤擋人；交通錐很小也擋（不會走穿過去） */
function propColliders(h, blocked) {
	const r = scatterAll(h, blocked, {
		mound: 0,
		debris: 0,
		tufts: 0,
		flowers: 0,
		props: 150
	});
	const out = [];
	const seen = /* @__PURE__ */ new Set();
	for (const m of r.junk.values()) for (const [type, list] of m) for (const it of list) {
		const rad = type === "pallet" ? .62 : type === "coil" ? .5 * it.s + .08 : type === "cone" ? .2 : 0;
		if (!rad) continue;
		const key = `${it.x.toFixed(1)},${it.z.toFixed(1)}`;
		if (seen.has(key)) continue;
		seen.add(key);
		out.push({
			id: `prop-${type}-${out.length}`,
			x: it.x,
			z: it.z,
			r: rad
		});
	}
	return out;
}
/** 垃圾堆碰撞（與高畫質擺放相同的垃圾堆位置；畫質只影響垃圾山與植被數量，不影響垃圾堆與碰撞） */
function pileColliders(h, blocked) {
	return scatterAll(h, blocked, {
		mound: 0,
		debris: 0,
		tufts: 0,
		flowers: 0
	}).piles.map((p) => ({
		id: p.id,
		x: p.x,
		z: p.z,
		r: p.r + .2
	}));
}
// src/world/colliderGrid.ts
var ColliderGrid = class ColliderGrid {
	cell;
	buckets = /* @__PURE__ */ new Map();
	stamp;
	tick = 0;
	size;
	constructor(items, cell = 8) {
		this.cell = cell;
		this.size = items.length;
		this.stamp = new Uint32Array(items.length);
		items.forEach((it, i) => {
			const i0 = Math.floor((it.x - it.bound) / cell);
			const i1 = Math.floor((it.x + it.bound) / cell);
			const j0 = Math.floor((it.z - it.bound) / cell);
			const j1 = Math.floor((it.z + it.bound) / cell);
			for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
				const key = ColliderGrid.key(k, j);
				let b = this.buckets.get(key);
				if (!b) {
					b = [];
					this.buckets.set(key, b);
				}
				b.push(i);
			}
		});
	}
	static key(i, j) {
		return (i + 32768) * 65536 + (j + 32768);
	}
	/** 範圍 (x,z)±r 內可能碰到的碰撞物索引（遞增排序） */
	query(x, z, r, out = []) {
		out.length = 0;
		this.tick = this.tick + 1 >>> 0 || 1;
		const c = this.cell;
		const i0 = Math.floor((x - r) / c);
		const i1 = Math.floor((x + r) / c);
		const j0 = Math.floor((z - r) / c);
		const j1 = Math.floor((z + r) / c);
		for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
			const b = this.buckets.get(ColliderGrid.key(i, j));
			if (!b) continue;
			for (const idx of b) {
				if (this.stamp[idx] === this.tick) continue;
				this.stamp[idx] = this.tick;
				out.push(idx);
			}
		}
		out.sort((a, b) => a - b);
		return out;
	}
};
// src/maps/junkyard/landmarkColliders.gen.ts
const LANDMARK_FOOTPRINTS = {
	"colossus": [
		[
			99.25,
			-54.25,
			.25,
			6.75
		],
		[
			98.5,
			-57,
			.5,
			3.5
		],
		[
			99.75,
			-53.75,
			.25,
			6.75
		],
		[
			96.75,
			-56.75,
			1.25,
			3.25
		],
		[
			100.5,
			-53,
			.5,
			7
		],
		[
			95,
			-56.5,
			.5,
			3
		],
		[
			101.5,
			-49.75,
			.5,
			9.75
		],
		[
			94.25,
			-56.5,
			.25,
			2.5
		],
		[
			102.25,
			-49,
			.25,
			10
		],
		[
			106.5,
			-49.25,
			1.5,
			9.75
		],
		[
			103.75,
			-48.75,
			1.25,
			9.75
		],
		[
			108.25,
			-49,
			.25,
			9.5
		],
		[
			93.75,
			-55.75,
			.25,
			1.75
		],
		[
			108.75,
			-48,
			.25,
			8.5
		],
		[
			109.25,
			-48,
			.25,
			8
		],
		[
			93.25,
			-55,
			.25,
			.5
		],
		[
			109.75,
			-47.75,
			.25,
			7.75
		],
		[
			110.25,
			-47.5,
			.25,
			7.5
		],
		[
			110.75,
			-47,
			.25,
			7
		],
		[
			98.75,
			-50.75,
			.25,
			2.75
		],
		[
			111.25,
			-46.75,
			.25,
			6.75
		],
		[
			112.25,
			-47,
			.75,
			6
		],
		[
			113.25,
			-46.75,
			.25,
			5.75
		],
		[
			113.75,
			-46.75,
			.25,
			5.25
		],
		[
			114.5,
			-47.25,
			.5,
			4.25
		],
		[
			115.5,
			-47.5,
			.5,
			3.5
		],
		[
			116.5,
			-47.75,
			.5,
			2.75
		],
		[
			117.25,
			-46.75,
			.25,
			1.25
		],
		[
			100.75,
			-43,
			.25,
			3
		],
		[
			116.25,
			-44.75,
			.25,
			.25
		],
		[
			115.25,
			-43.5,
			.25,
			.5
		],
		[
			100.25,
			-42.25,
			.25,
			1.25
		],
		[
			99.75,
			-42.25,
			.25,
			.75
		],
		[
			114.25,
			-42.5,
			.25,
			.5
		],
		[
			112,
			-40.5,
			.5,
			.5
		],
		[
			101.75,
			-39.75,
			.25,
			.25
		],
		[
			106.25,
			-39.25,
			1.25,
			.25
		],
		[
			104,
			-38.75,
			.5,
			.25
		]
	],
	"furnace1": [
		[
			-63,
			92,
			2,
			4
		],
		[
			-60.75,
			92.75,
			.25,
			4.25
		],
		[
			-65.5,
			92,
			.5,
			3
		],
		[
			-60,
			92.75,
			.5,
			3.75
		],
		[
			-66.5,
			91.75,
			.5,
			2.25
		],
		[
			-59.25,
			93,
			.25,
			3.5
		],
		[
			-67.25,
			91.5,
			.25,
			1.5
		],
		[
			-58.75,
			93.25,
			.25,
			3.25
		],
		[
			-58.25,
			93.75,
			.25,
			2.25
		],
		[
			-57.75,
			94.25,
			.25,
			1.75
		],
		[
			-66.25,
			94.25,
			.25,
			.25
		],
		[
			-65.25,
			95.25,
			.25,
			.25
		],
		[
			-62.75,
			96.25,
			1.75,
			.25
		],
		[
			-62.25,
			96.75,
			1.25,
			.25
		]
	],
	"furnace2": [
		[
			-70.25,
			58,
			.25,
			4
		],
		[
			-71.5,
			57.5,
			1,
			3
		],
		[
			-69.25,
			58.25,
			.75,
			3.75
		],
		[
			-72.75,
			57.75,
			.25,
			2.75
		],
		[
			-68,
			58.25,
			.5,
			3.25
		],
		[
			-73.5,
			57.25,
			.5,
			1.75
		],
		[
			-67.25,
			58.5,
			.25,
			3
		],
		[
			-74.25,
			56.75,
			.25,
			.25
		],
		[
			-66.75,
			59,
			.25,
			2.5
		],
		[
			-66.25,
			59.25,
			.25,
			1.75
		],
		[
			-65.75,
			59.25,
			.25,
			.75
		],
		[
			-73.25,
			59.25,
			.25,
			.25
		],
		[
			-71.25,
			61,
			.75,
			.5
		],
		[
			-68.25,
			61.75,
			.25,
			.25
		]
	],
	"reactor": [
		[
			22,
			127.75,
			2,
			4.25
		],
		[
			19,
			133.5,
			1,
			9
		],
		[
			25,
			133.5,
			1,
			9
		],
		[
			17.5,
			133.5,
			.5,
			8.5
		],
		[
			26.25,
			133.75,
			.25,
			8.75
		],
		[
			16.5,
			133.5,
			.5,
			8
		],
		[
			27.5,
			133.25,
			1,
			7.75
		],
		[
			15.5,
			133.5,
			.5,
			7.5
		],
		[
			28.75,
			133.5,
			.25,
			7.5
		],
		[
			14.75,
			133.5,
			.25,
			6.5
		],
		[
			14.25,
			133.5,
			.25,
			5.5
		],
		[
			29.5,
			133.5,
			.5,
			5.5
		],
		[
			13.75,
			133.25,
			.25,
			4.75
		],
		[
			30.25,
			133.25,
			.25,
			4.75
		],
		[
			13.25,
			133.5,
			.25,
			4
		],
		[
			30.75,
			133.5,
			.25,
			4
		],
		[
			12.75,
			133.5,
			.25,
			3
		],
		[
			31.25,
			133.75,
			.25,
			3.25
		],
		[
			12.25,
			133.5,
			.25,
			2.5
		],
		[
			31.75,
			133.5,
			.25,
			2.5
		],
		[
			11.75,
			133.5,
			.25,
			2
		],
		[
			32.25,
			133.5,
			.25,
			2
		],
		[
			20.25,
			137.75,
			.25,
			5.75
		],
		[
			23.75,
			137.75,
			.25,
			5.75
		],
		[
			22,
			139.25,
			1.5,
			4.25
		],
		[
			29.25,
			139.5,
			.25,
			.5
		],
		[
			27.25,
			141.25,
			.75,
			.25
		]
	],
	"bd_fac1": [
		[
			-91.25,
			90.5,
			1.25,
			9
		],
		[
			-93.25,
			82.75,
			.75,
			.75
		],
		[
			-76.5,
			90.75,
			1.5,
			8.75
		],
		[
			-89.25,
			91.25,
			.75,
			8.75
		],
		[
			-78.75,
			91.25,
			.75,
			8.75
		],
		[
			-74.25,
			91,
			.75,
			8.5
		],
		[
			-88.25,
			91,
			.25,
			8
		],
		[
			-84,
			91,
			1,
			8
		],
		[
			-79.75,
			91,
			.25,
			8
		],
		[
			-73.25,
			84.5,
			.25,
			1.5
		],
		[
			-93,
			88,
			.5,
			4.5
		],
		[
			-86.5,
			91.25,
			1.5,
			7.75
		],
		[
			-81.5,
			91.25,
			1.5,
			7.75
		],
		[
			-94,
			89.75,
			.5,
			2.25
		],
		[
			-94.75,
			89.5,
			.25,
			1.5
		],
		[
			-73.25,
			94.5,
			.25,
			5
		],
		[
			-93.75,
			92.25,
			.25,
			.25
		],
		[
			-92.75,
			96,
			.25,
			3.5
		],
		[
			-93.25,
			98.25,
			.25,
			1.25
		],
		[
			-84.75,
			99.25,
			.25,
			.25
		]
	],
	"bd_fac3": [
		[
			-90.25,
			56.5,
			1.25,
			7
		],
		[
			-91.75,
			56.75,
			.25,
			6.75
		],
		[
			-87.25,
			52,
			1.75,
			2
		],
		[
			-94.25,
			57,
			2.25,
			6.5
		],
		[
			-85.25,
			52,
			.25,
			.5
		],
		[
			-87.5,
			58.75,
			1.5,
			4.75
		],
		[
			-85.75,
			60.5,
			.25,
			1.5
		]
	],
	"bd_rec1": [
		[
			-82.25,
			-30,
			3.75,
			5
		],
		[
			-89.25,
			-29.5,
			3.25,
			4
		],
		[
			-78,
			-32.75,
			.5,
			.25
		],
		[
			-78.25,
			-29.75,
			.25,
			2.75
		],
		[
			-93.25,
			-29,
			.75,
			1.5
		],
		[
			-77.75,
			-27.75,
			.25,
			.25
		],
		[
			-93,
			-27.25,
			.5,
			.25
		]
	],
	"bd_fac2": [
		[
			-39.25,
			55.25,
			.25,
			2.25
		],
		[
			-31,
			59,
			.5,
			6
		],
		[
			-39.75,
			55.25,
			.25,
			1.75
		],
		[
			-38.5,
			55.75,
			.5,
			2.25
		],
		[
			-32.75,
			59.25,
			1.25,
			5.75
		],
		[
			-30.25,
			59.25,
			.25,
			5.75
		],
		[
			-40.25,
			54.75,
			.25,
			.75
		],
		[
			-37.75,
			57,
			.25,
			3
		],
		[
			-34.5,
			59.75,
			.5,
			5.75
		],
		[
			-36.25,
			57.25,
			1.25,
			2.75
		],
		[
			-29.5,
			59.75,
			.5,
			5.25
		],
		[
			-28.5,
			60.5,
			.5,
			5
		],
		[
			-27.75,
			61.75,
			.25,
			5.75
		],
		[
			-27.25,
			62,
			.25,
			5
		],
		[
			-38.25,
			58.25,
			.25,
			.25
		],
		[
			-26.75,
			62.25,
			.25,
			4.25
		],
		[
			-36,
			60.5,
			1,
			.5
		],
		[
			-26.25,
			63.5,
			.25,
			3
		],
		[
			-35.75,
			61.5,
			.75,
			.5
		],
		[
			-25.5,
			63.75,
			.5,
			2.25
		],
		[
			-35.5,
			63,
			.5,
			1
		],
		[
			-24.75,
			64,
			.25,
			2
		],
		[
			-24.25,
			64.75,
			.25,
			1.25
		],
		[
			-35.25,
			64.25,
			.25,
			.25
		],
		[
			-23.75,
			64.75,
			.25,
			.75
		],
		[
			-33.25,
			65.25,
			.75,
			.25
		],
		[
			-29.25,
			65.25,
			.25,
			.25
		],
		[
			-33.75,
			65.75,
			.75,
			.25
		],
		[
			-28.25,
			66.5,
			.25,
			1
		],
		[
			-34.25,
			66.25,
			.25,
			.25
		]
	],
	"crane1": [[
		-72,
		-47,
		4,
		4
	]],
	"crane2": [
		[
			-43,
			-6,
			2.5,
			3.5
		],
		[
			-46.25,
			-5.75,
			.75,
			3.25
		],
		[
			-47.25,
			-5.75,
			.25,
			1.25
		]
	],
	"crane3": [[
		6,
		-60,
		3,
		3
	]]
};
// src/maps/junkyard/buildingSlots.ts
const BUILDING_PLACEMENTS = [
	{
		id: "bd_fac1",
		model: "machining",
		replaces: "fac1",
		x: -84,
		z: 90.6,
		y: 14,
		yaw: Math.PI,
		s: 1,
		zone: "factory"
	},
	{
		id: "bd_fac3",
		model: "machining",
		replaces: "fac3",
		x: -90.85,
		z: 56.5,
		y: 14,
		yaw: Math.PI / 2,
		s: .62,
		zone: "factory"
	},
	{
		id: "bd_rec1",
		model: "sorting",
		replaces: "rec1",
		x: -86,
		z: -30,
		y: 6,
		yaw: Math.PI,
		s: 1,
		zone: "recycle"
	},
	{
		id: "bd_fac2",
		model: "power",
		replaces: "fac2",
		x: -32,
		z: 60,
		y: 14,
		yaw: Math.PI + .2,
		s: 1,
		zone: "factory"
	}
];
// src/maps/junkyard/terrain.ts
/**
* 星廢垃圾場：地形高度、可走判定、碰撞與移動（純邏輯，不依賴 Babylon；伺服器與單元測試可共用）。
*
* - groundHeight：地形網格（畫面）的高度＝基底起伏＋山丘／垃圾山＋高台＋運河／水池＋坡道
* - walkHeight：玩家實際站立的高度＝地形，加上橋、金屬步道、階梯、平台（在範圍內時取較高者）
* - 可走判定：預先以 0.5 m 格網計算坡度（≤ 35°）；橋與步道的邊緣落差大，自然不可走（另有欄杆外觀）
* - 碰撞物：圓形與旋轉矩形，移動時推出
*/
/** 高台內部的「到邊緣距離」（正＝在內部） */
function plateauInside(p, x, z) {
	if (p.shape === "circle") return p.hx - Math.hypot(x - p.x, z - p.z);
	const qx = Math.abs(x - p.x) - (p.hx - p.round);
	const qz = Math.abs(z - p.z) - (p.hz - p.round);
	return -(Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - p.round);
}
/** 基底細微起伏（低地 ±0.35 m；不影響可走） */
function baseNoise(x, z) {
	return .22 * Math.sin(x * .083 + z * .031) + .16 * Math.sin(z * .097 - x * .044 + 1.3) + .08 * Math.sin((x + z) * .21);
}
/** 地形高度（畫面用；不含橋與平台） */
function groundHeight(x, z) {
	let h = baseNoise(x, z);
	for (const m of MOUNDS) {
		const dx = x - m.x;
		const dz = z - m.z;
		const d2 = dx * dx + dz * dz;
		const s2 = m.s * m.s;
		if (d2 > s2 * 16) continue;
		const g = Math.exp(-d2 / (2 * s2));
		h += m.h * g * (m.kind === "junk" ? 1 + .08 * Math.sin(dx * .9 + dz * .7) : 1);
	}
	const edge = Math.max(Math.abs(x), Math.abs(z));
	if (edge > 128) h += Math.pow((edge - 128) / 22, 2) * 26;
	for (const p of PLATEAUS) {
		const ins = plateauInside(p, x, z);
		if (ins < -p.cliff) continue;
		const w = smoothstep(-p.cliff, .5, ins);
		h = lerp(h, p.y, w);
	}
	for (const b of BASINS) {
		const d = polyDist(x, z, b.pts);
		if (d > b.r + 3) continue;
		const w = 1 - smoothstep(b.r * .55, b.r + 2.5, d);
		h = Math.min(h, lerp(h, b.bottom, w));
	}
	for (const r of RAMPS) {
		const s = segDist(x, z, r.a.x, r.a.z, r.b.x, r.b.z);
		const half = r.w / 2;
		if (s.d > half + 3) continue;
		const tc = Math.min(1, Math.max(0, s.t));
		const hr = lerp(r.a.y, r.b.y, tc);
		const along = s.t < 0 ? -s.t * Math.hypot(r.b.x - r.a.x, r.b.z - r.a.z) : s.t > 1 ? (s.t - 1) * Math.hypot(r.b.x - r.a.x, r.b.z - r.a.z) : 0;
		const lateral = Math.sqrt(Math.max(0, s.d * s.d - along * along));
		const w = (1 - smoothstep(half, half + 3, lateral)) * (1 - smoothstep(0, 3, along));
		h = lerp(h, hr, w);
	}
	return h;
}
function deckHeightAt(d, x, z) {
	const s = segDist(x, z, d.a.x, d.a.z, d.b.x, d.b.z);
	if (s.t < 0 || s.t > 1) return null;
	if (s.d > d.w / 2) return null;
	return lerp(d.a.y, d.b.y, s.t);
}
/** 玩家站立高度（地形與橋／平台取較高者） */
function walkHeight(x, z) {
	let h = groundHeight(x, z);
	for (const d of DECKS) {
		const dh = deckHeightAt(d, x, z);
		if (dh !== null && dh > h) h = dh;
	}
	return h;
}
function segBox(id, a, b, halfW) {
	const len = Math.hypot(b.x - a.x, b.z - a.z);
	return {
		kind: "box",
		id,
		x: (a.x + b.x) / 2,
		z: (a.z + b.z) / 2,
		hx: len / 2,
		hz: halfW,
		rot: Math.atan2(b.z - a.z, b.x - a.x)
	};
}
/** 管線支架位置（每段兩端與中點；外觀與碰撞共用） */
function pipeSupports() {
	const out = [];
	for (const p of PIPES) for (let i = 0; i < p.pts.length; i++) {
		const a = p.pts[i];
		out.push({
			id: `${p.id}-${i}`,
			x: a.x,
			z: a.z
		});
		const b = p.pts[i + 1];
		if (b) out.push({
			id: `${p.id}-${i}m`,
			x: (a.x + b.x) / 2,
			z: (a.z + b.z) / 2
		});
	}
	return out;
}
function buildColliders() {
	const c = [];
	for (const f of FACTORIES) c.push({
		kind: "box",
		id: f.id,
		x: f.x,
		z: f.z,
		hx: f.hx,
		hz: f.hz,
		rot: f.rot
	});
	for (const k of CRANES) c.push({
		kind: "circle",
		id: k.id,
		x: k.x,
		z: k.z,
		r: 2.4
	});
	for (const cv of CONVEYORS) c.push(segBox(cv.id, cv.a, cv.b, 1.1));
	for (const f of FURNACES) c.push({
		kind: "circle",
		id: f.id,
		x: f.x,
		z: f.z,
		r: f.r
	});
	for (const v of STEAM_VENTS) if (v.y - groundHeight(v.x, v.z) < 1) c.push({
		kind: "circle",
		id: v.id,
		x: v.x,
		z: v.z,
		r: .9
	});
	c.push({
		kind: "circle",
		id: "reactor",
		x: REACTOR.x,
		z: REACTOR.z,
		r: REACTOR.r
	});
	c.push({
		kind: "circle",
		id: "stack-w",
		x: 8,
		z: 128,
		r: 1.8
	});
	c.push({
		kind: "circle",
		id: "stack-e",
		x: 36,
		z: 128,
		r: 1.8
	});
	c.push({
		kind: "circle",
		id: "colossus",
		x: COLOSSUS.x,
		z: COLOSSUS.z,
		r: COLOSSUS.r
	});
	c.push({
		kind: "circle",
		id: "colossus-arm",
		x: COLOSSUS.x - 9 * Math.cos(COLOSSUS.yaw + .9),
		z: COLOSSUS.z - 9 * Math.sin(COLOSSUS.yaw + .9),
		r: 3.2
	});
	for (const cr of CRYSTALS) c.push({
		kind: "circle",
		id: `crystal-${cr.x}-${cr.z}`,
		x: cr.x,
		z: cr.z,
		r: .55 + cr.s * .25
	});
	for (const s of pipeSupports()) c.push({
		kind: "circle",
		id: `pipe-${s.id}`,
		x: s.x,
		z: s.z,
		r: .35
	});
	return c;
}
/** 點是否落在碰撞物（含額外邊距）內 */
function insideColliders(list, x, z, pad) {
	for (const c of list) if (c.kind === "circle") {
		if (Math.hypot(x - c.x, z - c.z) < c.r + pad) return true;
	} else {
		const co = Math.cos(c.rot);
		const si = Math.sin(c.rot);
		const dx = x - c.x;
		const dz = z - c.z;
		if (Math.abs(dx * co + dz * si) < c.hx + pad && Math.abs(-dx * si + dz * co) < c.hz + pad) return true;
	}
	return false;
}
/**
* 6.9／V2 的固定碰撞物（含程序化地標的碰撞圓）：只用來決定垃圾堆、碎屑、道具的擺放，
* 讓 V3 換上正式地標後，其他地方的垃圾配置完全不變。
*/
const SCATTER_COLLIDERS = buildColliders();
/** V3：四大地標依 GLB 實際外形產生的碰撞（取代 6.9 的程序化碰撞圓） */
const LANDMARK_IDS = /* @__PURE__ */ new Set([
	"colossus",
	"colossus-arm",
	"reactor",
	...FURNACES.map((f) => f.id),
	...CRANES.map((c) => c.id),
	...BUILDING_PLACEMENTS.map((b) => b.replaces)
]);
const LANDMARK_COLLIDERS = Object.entries(LANDMARK_FOOTPRINTS).flatMap(([id, boxes]) => boxes.map((b, i) => ({
	kind: "box",
	id: `lm-${id}-${i}`,
	x: b[0],
	z: b[1],
	hx: b[2],
	hz: b[3],
	rot: 0
})));
const LM_GRID = new ColliderGrid(LANDMARK_COLLIDERS.map((c) => ({
	x: c.x,
	z: c.z,
	bound: c.kind === "circle" ? c.r : Math.hypot(c.hx, c.hz)
})), 8);
const lmNear = [];
/** 點（含半徑 pad）是否落在地標佔地內 */
function insideLandmark(x, z, pad) {
	for (const i of LM_GRID.query(x, z, pad, lmNear)) if (insideColliders([LANDMARK_COLLIDERS[i]], x, z, pad)) return true;
	return false;
}
/** 全部碰撞物＝固定＋垃圾堆＋道具（位置與畫質無關；被地標壓住的垃圾堆、道具移除） */
const COLLIDERS = [
	...[...SCATTER_COLLIDERS.filter((c) => !LANDMARK_IDS.has(c.id)), ...LANDMARK_COLLIDERS],
	...pileColliders(groundHeight, (x, z, pad) => insideColliders(SCATTER_COLLIDERS, x, z, pad)).filter((p) => !insideLandmark(p.x, p.z, p.r * .6)).map((p) => ({
		kind: "circle",
		...p
	})),
	...propColliders(groundHeight, (x, z, pad) => insideColliders(SCATTER_COLLIDERS, x, z, pad)).filter((p) => !insideLandmark(p.x, p.z, p.r)).map((p) => ({
		kind: "circle",
		...p
	}))
];
/** V2：全部碰撞物的空間格（每次只檢查附近的碰撞物） */
const boundOf = (c) => c.kind === "circle" ? c.r : Math.hypot(c.hx, c.hz);
const COLLIDER_GRID = new ColliderGrid(COLLIDERS.map((c) => ({
	x: c.x,
	z: c.z,
	bound: boundOf(c)
})), 8);
const near = [];
/** 把點推出碰撞物（含玩家半徑）。用預設的 COLLIDERS 時走空間格，結果與逐一檢查相同 */
function pushOut(x, z, radius, colliders = COLLIDERS) {
	let hit = false;
	const indexed = colliders === COLLIDERS;
	for (let pass = 0; pass < 2; pass++) {
		const list = indexed ? COLLIDER_GRID.query(x, z, radius + 2, near) : null;
		const n = list ? list.length : colliders.length;
		for (let ii = 0; ii < n; ii++) {
			const c = list ? colliders[list[ii]] : colliders[ii];
			if (c.kind === "circle") {
				const dx = x - c.x;
				const dz = z - c.z;
				const R = c.r + radius;
				const d2 = dx * dx + dz * dz;
				if (d2 < R * R) {
					const d = Math.sqrt(d2) || 1e-6;
					x = c.x + dx / d * R;
					z = c.z + dz / d * R;
					hit = true;
				}
			} else {
				const co = Math.cos(c.rot);
				const si = Math.sin(c.rot);
				const dx = x - c.x;
				const dz = z - c.z;
				const lx = dx * co + dz * si;
				const lz = -dx * si + dz * co;
				const ex = c.hx + radius;
				const ez = c.hz + radius;
				if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
					hit = true;
					const px = ex - Math.abs(lx);
					const pz = ez - Math.abs(lz);
					let nx = lx;
					let nz = lz;
					if (px < pz) nx = Math.sign(lx || 1) * ex;
					else nz = Math.sign(lz || 1) * ez;
					x = c.x + nx * co - nz * si;
					z = c.z + nx * si + nz * co;
				}
			}
		}
	}
	return {
		x,
		z,
		hit
	};
}
const GRID_STEP = .5;
const GRID_HALF = 138;
const GRID_N = Math.round(276 / GRID_STEP) + 1;
const MAX_TAN = Math.tan(35 * Math.PI / 180);
var WalkGrid = class {
	n = GRID_N;
	heights;
	/** 1＝可走 */
	walk;
	buildMs;
	constructor() {
		const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
		const n = GRID_N;
		this.heights = new Float32Array(n * n);
		for (let j = 0; j < n; j++) {
			const z = -138 + j * GRID_STEP;
			for (let i = 0; i < n; i++) this.heights[j * n + i] = walkHeight(-138 + i * GRID_STEP, z);
		}
		this.walk = new Uint8Array(n * n);
		const lim = MAX_TAN * GRID_STEP;
		for (let j = 1; j < 552; j++) for (let i = 1; i < 552; i++) {
			const x = -138 + i * GRID_STEP;
			const z = -138 + j * GRID_STEP;
			if (Math.abs(x) > 136 || Math.abs(z) > 136) continue;
			const k = j * n + i;
			const h = this.heights[k];
			if (h < -.6) continue;
			if (Math.max(Math.abs(this.heights[k - 1] - h), Math.abs(this.heights[k + 1] - h), Math.abs(this.heights[k - n] - h), Math.abs(this.heights[k + n] - h)) <= lim) this.walk[k] = 1;
		}
		this.buildMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
	}
	idx(x, z) {
		const i = Math.round((x + GRID_HALF) / GRID_STEP);
		const j = Math.round((z + GRID_HALF) / GRID_STEP);
		if (i < 0 || j < 0 || i >= GRID_N || j >= GRID_N) return -1;
		return j * GRID_N + i;
	}
	walkable(x, z) {
		const k = this.idx(x, z);
		return k >= 0 && this.walk[k] === 1;
	}
	/** 雙線性內插的站立高度（比直接呼叫 walkHeight 快） */
	height(x, z) {
		const fx = (x + GRID_HALF) / GRID_STEP;
		const fz = (z + GRID_HALF) / GRID_STEP;
		const i = Math.floor(fx);
		const j = Math.floor(fz);
		if (i < 0 || j < 0 || i >= 552 || j >= 552) return walkHeight(x, z);
		const tx = fx - i;
		const tz = fz - j;
		const n = GRID_N;
		const h00 = this.heights[j * n + i];
		const h10 = this.heights[j * n + i + 1];
		const h01 = this.heights[(j + 1) * n + i];
		const h11 = this.heights[(j + 1) * n + i + 1];
		return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
	}
	/** 可走格子數（報告用：可走面積 m²＝數量 × 0.25） */
	walkableCells() {
		let c = 0;
		for (let k = 0; k < this.walk.length; k++) c += this.walk[k];
		return c;
	}
};
/** 單步移動：先試完整位移，不行再沿 X／Z 滑動；回傳實際位置 */
function resolveMove(grid, x0, z0, x1, z1, radius = .3, colliders = COLLIDERS) {
	const ok = (x, z) => {
		const p = pushOut(x, z, radius, colliders);
		if (!grid.walkable(p.x, p.z)) return null;
		const dh = Math.abs(grid.height(p.x, p.z) - grid.height(x0, z0));
		const dist = Math.hypot(p.x - x0, p.z - z0);
		if (dh > Math.max(.35, dist * MAX_TAN * 1.15)) return null;
		return p;
	};
	if (!grid.walkable(x0, z0)) {
		const p = pushOut(x1, z1, radius, colliders);
		return {
			x: p.x,
			z: p.z,
			blocked: false
		};
	}
	const full = ok(x1, z1);
	if (full) return {
		...full,
		blocked: false
	};
	const sx = ok(x1, z0);
	const sz = ok(x0, z1);
	if (sx && sz) return Math.abs(x1 - x0) >= Math.abs(z1 - z0) ? {
		...sx,
		blocked: true
	} : {
		...sz,
		blocked: true
	};
	if (sx) return {
		...sx,
		blocked: true
	};
	if (sz) return {
		...sz,
		blocked: true
	};
	return {
		x: x0,
		z: z0,
		blocked: true
	};
}
FIELD_NORTH_PORTAL_PROPOSAL.id, FIELD_NORTH_PORTAL_PROPOSAL.x, FIELD_NORTH_PORTAL_PROPOSAL.z, FIELD_NORTH_PORTAL_PROPOSAL.triggerR, JUNKYARD_ARRIVAL.x, JUNKYARD_ARRIVAL.z, JUNKYARD_ARRIVAL.yaw;
/** 垃圾場入口 → 原野北端 */
const JUNKYARD_ENTRY = {
	id: JUNKYARD_ENTRY_PORTAL.id,
	x: JUNKYARD_ENTRY_PORTAL.x,
	z: JUNKYARD_ENTRY_PORTAL.z,
	visualR: JUNKYARD_ENTRY_PORTAL.visualR,
	triggerR: JUNKYARD_ENTRY_PORTAL.triggerR,
	open: true,
	to: {
		map: "starsprout",
		x: FIELD_NORTH_ARRIVAL.x,
		z: FIELD_NORTH_ARRIVAL.z,
		yaw: FIELD_NORTH_ARRIVAL.yaw
	},
	label: "往 星芽原野（Lv1–10）"
};
// src/maps/junkyard/authority.ts
/**
* 星廢垃圾場：伺服器地圖權威資料（2026-11-29，Claude B → Claude D）
*
* 用途：讓 D 把 multiplayer/shared/maps.ts 的 junkyardTestAuthority（80 m 測試平地）換成正式垃圾場。
* 全部「唯讀引用」客戶端同一份純邏輯模組（不依賴 Babylon，可在 Node 伺服器執行）：
*   地形高度與可走格  terrain.ts  groundHeight／walkHeight／WalkGrid（0.5 m 格、坡度 ≤ 35°、水面不可走）
*   碰撞            terrain.ts  COLLIDERS（圓＋旋轉矩形：地形碰撞、地標外形、3 棟廠房、垃圾堆、高台道具）
*   單步移動        terrain.ts  resolveMove（與客戶端完全同一個函式：推出碰撞 → 可走格 → 每步高度差限制 → 沿軸滑動）
*   出生區          layout.ts   SPAWNS（11 區，M008～M014）
*   傳送陣          game/junkyardPortals.ts  JUNKYARD_ENTRY（垃圾場南端 → 原野北端）
* 介面形狀與 D 的 MapAuthority 相同（id／resolve／legal／ground／spawn／portals／terrainQuery），
* 另外提供 monsterZones、monsterSpawnPoints、arena 等欄位。地圖代碼由 A 決定（這裡暫用 "junkyard"）。
*/
/** 玩家站立判定半徑（與 D 的原野權威相同：PLAYER_RADIUS × 0.9） */
const STAND_R = PLAYER_RADIUS * .9;
/** 抵達點附近的多人錯開位置（3 × 2，間隔 0.8 m；單元測試確認全部合法） */
const ARRIVAL_OFFSETS = [
	[0, 0],
	[-.8, 0],
	[.8, 0],
	[0, .8],
	[-.8, .8],
	[.8, .8]
];
/**
* 每隻怪物的固定出生點：在各出生區內、可走、不在碰撞物內、彼此間隔 ≥ 2.5 m（Boss 在區中心）。
* 數量＝各區同時存在上限（cap）。亂數種子固定 → 伺服器與客戶端每次結果相同。
*/
function buildMonsterSpawnPoints(grid, colliders = COLLIDERS) {
	const out = [];
	const r = rng(20261129);
	for (const s of SPAWNS) {
		const mine = [];
		if (s.boss) mine.push({
			zone: s.id,
			monster: s.monster,
			x: s.x,
			z: s.z,
			y: grid.height(s.x, s.z)
		});
		else for (let t = 0; mine.length < s.cap && t < 4e3; t++) {
			const a = r() * Math.PI * 2;
			const rr = Math.sqrt(r()) * (s.r - 1);
			const x = Math.round((s.x + Math.cos(a) * rr) * 10) / 10;
			const z = Math.round((s.z + Math.sin(a) * rr) * 10) / 10;
			if (!grid.walkable(x, z) || pushOut(x, z, .8, colliders).hit) continue;
			if (mine.some((p) => Math.hypot(p.x - x, p.z - z) < 2.5)) continue;
			mine.push({
				zone: s.id,
				monster: s.monster,
				x,
				z,
				y: Math.round(grid.height(x, z) * 100) / 100
			});
		}
		out.push(...mine);
	}
	return out;
}
function createJunkyardAuthority(id = "junkyard", grid = new WalkGrid()) {
	const colliders = COLLIDERS;
	const canStand = (x, z, radius) => grid.walkable(x, z) && !pushOut(x, z, radius, colliders).hit;
	const terrainQuery = {
		canStand,
		clampMove: (from, to, radius) => {
			const dx = to.x - from.x;
			const dz = to.z - from.z;
			const len = Math.hypot(dx, dz);
			if (len < 1e-9) return {
				x: from.x,
				z: from.z
			};
			const n = Math.ceil(len / .05);
			let last = {
				x: from.x,
				z: from.z
			};
			for (let i = 1; i <= n; i++) {
				const p = {
					x: from.x + dx * i / n,
					z: from.z + dz * i / n
				};
				if (!canStand(p.x, p.z, radius)) return last;
				last = p;
			}
			return last;
		}
	};
	const e = JUNKYARD_ENTRY;
	return {
		id,
		resolve: (x0, z0, x1, z1) => {
			const q = resolveMove(grid, x0, z0, x1, z1, PLAYER_RADIUS, colliders);
			return {
				x: q.x,
				z: q.z
			};
		},
		legal: (x, z) => canStand(x, z, STAND_R),
		ground: (x, z) => grid.height(x, z),
		spawn: (i) => {
			const k = (i % ARRIVAL_OFFSETS.length + ARRIVAL_OFFSETS.length) % ARRIVAL_OFFSETS.length;
			const [ox, oz] = ARRIVAL_OFFSETS[k];
			return {
				x: JUNKYARD_ARRIVAL.x + ox,
				z: JUNKYARD_ARRIVAL.z + oz,
				yaw: JUNKYARD_ARRIVAL.yaw
			};
		},
		portals: [{
			id: e.id,
			x: e.x,
			z: e.z,
			triggerR: e.triggerR,
			armR: e.triggerR + 1,
			to: {
				map: e.to.map,
				x: e.to.x,
				z: e.to.z,
				yaw: e.to.yaw
			}
		}],
		terrainQuery,
		colliders,
		monsterZones: SPAWNS,
		monsterSpawnPoints: buildMonsterSpawnPoints(grid, colliders),
		arena: {
			x: ARENA.x,
			z: ARENA.z,
			r: ARENA.r,
			y: ARENA.y
		},
		reactor: {
			x: REACTOR.x,
			z: REACTOR.z,
			r: REACTOR.r
		},
		bounds: { half: 136 }
	};
}
/** FNV-1a 32 位元雜湊（位元組） */
function fnv1a(bytes) {
	let h = 0x811c9dc5;
	for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619) >>> 0;
	return h.toString(16).padStart(8, "0");
}
const fnvText = (s) => fnv1a(new TextEncoder().encode(s));
const r3 = (v) => Math.round(v * 1e3) / 1e3;
/** 計算核對值：伺服器端用自己的 createJunkyardAuthority() 結果呼叫，與 docs/maps/junkyard_server_map.json 的 parity 比較 */
function junkyardParity(a, grid) {
	const colliders = a.colliders.map((c) => c.kind === "circle" ? `c|${c.id}|${r3(c.x)}|${r3(c.z)}|${r3(c.r)}` : `b|${c.id}|${r3(c.x)}|${r3(c.z)}|${r3(c.hx)}|${r3(c.hz)}|${r3(c.rot)}`).join("\n");
	const spawns = [...a.monsterZones.map((s) => `z|${s.id}|${s.monster}|${s.x}|${s.z}|${s.r}|${s.leash}|${s.cap}|${s.aggroR}|${s.elite ? 1 : 0}|${s.boss ? 1 : 0}`), ...a.monsterSpawnPoints.map((p) => `p|${p.zone}|${p.monster}|${p.x}|${p.z}|${p.y}`)].join("\n");
	const links = [
		...a.portals.map((p) => `portal|${p.id}|${p.x}|${p.z}|${p.triggerR}|${p.armR}|${p.to.map}|${p.to.x}|${p.to.z}|${r3(p.to.yaw)}`),
		...[
			0,
			1,
			2,
			3,
			4,
			5
		].map((i) => {
			const s = a.spawn(i);
			return `arrive|${i}|${r3(s.x)}|${r3(s.z)}|${r3(s.yaw)}`;
		}),
		`arena|${a.arena.x}|${a.arena.z}|${a.arena.r}|${a.arena.y}`,
		`reactor|${a.reactor.x}|${a.reactor.z}|${a.reactor.r}`
	].join("\n");
	const rnd = rng(77001);
	const beh = [];
	for (let i = 0; i < 2e3; i++) {
		const x = (rnd() * 2 - 1) * a.bounds.half;
		const z = (rnd() * 2 - 1) * a.bounds.half;
		beh.push(`${r3(a.ground(x, z))}|${a.legal(x, z) ? 1 : 0}`);
	}
	let x = a.spawn(0).x;
	let z = a.spawn(0).z;
	for (let i = 0; i < 2e3; i++) {
		const ang = rnd() * Math.PI * 2;
		const q = a.resolve(x, z, x + Math.cos(ang) * .17, z + Math.sin(ang) * .17);
		x = q.x;
		z = q.z;
		beh.push(`${r3(x)}|${r3(z)}`);
	}
	return {
		heights: fnv1a(new Uint8Array(grid.heights.buffer, grid.heights.byteOffset, grid.heights.byteLength)),
		walk: fnv1a(grid.walk),
		colliders: fnvText(colliders),
		spawns: fnvText(spawns),
		links: fnvText(links),
		behavior: fnvText(beh.join("\n")),
		counts: {
			colliders: a.colliders.length,
			zones: a.monsterZones.length,
			spawnPoints: a.monsterSpawnPoints.length,
			walkableCells: grid.walkableCells()
		}
	};
}
export { WalkGrid, buildMonsterSpawnPoints, createJunkyardAuthority, fnv1a, junkyardParity };
