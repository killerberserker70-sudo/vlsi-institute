const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function initDatabase(dbPath, uploadsDir) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  if (uploadsDir) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      role TEXT NOT NULL DEFAULT 'student',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS courses (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      order_num INTEGER NOT NULL,
      title TEXT NOT NULL,
      duration TEXT NOT NULL,
      badge TEXT NOT NULL,
      summary TEXT NOT NULL,
      tools TEXT NOT NULL,
      capstone_title TEXT NOT NULL,
      capstone_summary TEXT NOT NULL,
      next_batch TEXT NOT NULL,
      schedule TEXT NOT NULL,
      fee_inr INTEGER NOT NULL,
      syllabus_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ece_subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      year INTEGER NOT NULL,
      semester INTEGER NOT NULL,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      credits INTEGER NOT NULL,
      topics_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      track_label TEXT NOT NULL,
      course_id TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      specs_json TEXT NOT NULL,
      deliverables_json TEXT NOT NULL,
      code_snippet TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS enrollments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      student_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      track_type TEXT NOT NULL,
      course_id TEXT NOT NULL,
      batch_preference TEXT NOT NULL,
      include_career_addons INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'enrolled',
      progress_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS demo_bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      course_interest TEXT NOT NULL,
      preferred_slot TEXT NOT NULL,
      message TEXT,
      status TEXT NOT NULL DEFAULT 'confirmed',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS certificates (
      certificate_id TEXT PRIMARY KEY,
      student_name TEXT NOT NULL,
      course_id TEXT NOT NULL,
      course_title TEXT NOT NULL,
      project_title TEXT NOT NULL,
      grade TEXT NOT NULL,
      issued_date TEXT NOT NULL,
      instructor TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'verified'
    );

    CREATE TABLE IF NOT EXISTS demo_videos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      course_tag TEXT NOT NULL,
      youtube_url TEXT NOT NULL,
      youtube_id TEXT NOT NULL,
      description TEXT,
      duration TEXT,
      created_by TEXT NOT NULL DEFAULT 'Institute Admin',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Announcement',
      body TEXT NOT NULL,
      attachment_name TEXT,
      attachment_path TEXT,
      attachment_mime TEXT,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL DEFAULT 'Institute Admin',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_code TEXT NOT NULL UNIQUE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      student_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      course_id TEXT NOT NULL,
      course_title TEXT NOT NULL,
      amount_inr INTEGER NOT NULL,
      utr_number TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'UPI QR Scanner',
      status TEXT NOT NULL DEFAULT 'submitted',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedDatabase(db, uploadsDir);
  return db;
}

function seedDatabase(db, uploadsDir) {
  const courseCount = db.prepare('SELECT COUNT(*) AS count FROM courses').get().count;
  if (courseCount === 0) {
    const insertCourse = db.prepare(`
      INSERT INTO courses (id, code, order_num, title, duration, badge, summary, tools, capstone_title, capstone_summary, next_batch, schedule, fee_inr, syllabus_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const courses = [
      {
        id: 'digital-design',
        code: 'COURSE 1 · 6–8 MONTHS',
        order_num: 1,
        title: 'Digital Design Circuits',
        duration: '6–8 Months',
        badge: 'Free tools',
        summary: 'Logic gates, combinational and sequential circuits, state machines, timing and metastability with Icarus Verilog and GTKWave.',
        tools: 'Icarus Verilog, GTKWave, DigitalJS',
        capstone_title: 'Pipelined Traffic & UART Controller',
        capstone_summary: 'Design, simulate, and waveform-verify a multi-mode FSM UART transceiver with metastability-safe synchronizers.',
        next_batch: 'January 12, 2027',
        schedule: 'Sat & Sun · 7:00 PM IST (Live + Recorded Labs)',
        fee_inr: 14999,
        syllabus: [
          { module: 'Module 1: Number Systems & Boolean Algebra', weeks: 'Weeks 1–3', topics: ['Signed/unsigned arithmetic & fixed-point representation', 'K-Maps, Quine-McCluskey minimization', 'CMOS switch-level gate behavior & noise margins'] },
          { module: 'Module 2: Combinational Building Blocks', weeks: 'Weeks 4–7', topics: ['Muxes, decoders, encoders, priority arbiters', 'Carry-lookahead adders & ALU datapaths', 'Hazard analysis and glitch-free logic'] },
          { module: 'Module 3: Sequential Logic & FSM Design', weeks: 'Weeks 8–13', topics: ['Latches vs Flip-Flops, setup/hold constraints', 'Mealy & Moore state machines, one-hot encoding', 'Counters, shift registers, LFSRs'] },
          { module: 'Module 4: Timing, Metastability & Simulation', weeks: 'Weeks 14–20', topics: ['Clock skew, slack, and static timing basics', '2-FF synchronizers and MTBF calculations', 'Testbench simulation in Icarus Verilog & GTKWave'] },
          { module: 'Module 5: Capstone Project & Code Review', weeks: 'Weeks 21–26', topics: ['UART + FSM design spec to RTL simulation', 'Waveform debugging & corner-case validation', '1-on-1 review with Senior RTL Engineer'] }
        ]
      },
      {
        id: 'rtl-design',
        code: 'COURSE 2 · 6–8 MONTHS',
        order_num: 2,
        title: 'RTL Design',
        duration: '6–8 Months',
        badge: 'SPI controller',
        summary: 'Synthesisable Verilog and SystemVerilog, pipelines, clock domains, lint and synthesis checks using Yosys and Verilator.',
        tools: 'Verilog, SystemVerilog, Yosys, Verilator, GTKWave',
        capstone_title: 'SPI Controller',
        capstone_summary: 'A complete synthesisable SPI Master/Slave controller with configurable CPOL/CPHA, APB register interface, Verilator lint signoff, and Yosys gate-level netlist synthesis.',
        next_batch: 'January 19, 2027',
        schedule: 'Tue & Thu · 8:00 PM IST + Weekend Lab',
        fee_inr: 18999,
        syllabus: [
          { module: 'Module 1: Synthesisable Verilog & SystemVerilog', weeks: 'Weeks 1–5', topics: ['always_comb, always_ff, always_latch & avoiding unintended latches', 'Blocking vs non-blocking rules & parameterized RTL', 'Interfaces, packages, enums, and packed structs'] },
          { module: 'Module 2: Microarchitecture & Pipelining', weeks: 'Weeks 6–11', topics: ['Valid/ready handshake & AXI-Stream skid buffers', 'Pipeline hazards, forwarding, and backpressure', 'Arbiter topologies (round-robin, fixed priority)'] },
          { module: 'Module 3: Multi-Clock Domains & CDC', weeks: 'Weeks 12–17', topics: ['Gray-coded asynchronous FIFOs', 'Reset synchronization (async assert, sync deassert)', 'Pulse & mux-based CDC synchronizers'] },
          { module: 'Module 4: Lint, Synthesis & PPA Optimization', weeks: 'Weeks 18–22', topics: ['Verilator strict linting & warning zeroing', 'Yosys RTL-to-gate synthesis & area/timing tradeoffs', 'Static Timing Analysis (STA) constraints & SDC basics'] },
          { module: 'Module 5: Flagship Capstone — SPI Controller', weeks: 'Weeks 23–28', topics: ['APB slave register bank & TX/RX FIFOs', 'Configurable clock divider & 4 SPI modes', 'Synthesis signoff & industry portfolio review'] }
        ]
      },
      {
        id: 'design-verification',
        code: 'COURSE 3 · 6–8 MONTHS',
        order_num: 3,
        title: 'Design Verification',
        duration: '6–8 Months',
        badge: 'I2C VIP',
        summary: 'SystemVerilog testbenches, constrained-random coverage, UVM and assertions using cocotb, pyuvm and EDA Playground.',
        tools: 'SystemVerilog, UVM, cocotb, pyuvm, EDA Playground',
        capstone_title: 'I2C Verification IP',
        capstone_summary: 'Reusable I2C Verification IP featuring constrained-random sequences, scoreboard, SVA protocol assertions, and 100% functional + code coverage closure.',
        next_batch: 'January 26, 2027',
        schedule: 'Sat & Sun · 10:00 AM IST (Live + Debug Clinics)',
        fee_inr: 19999,
        syllabus: [
          { module: 'Module 1: SystemVerilog OOP & Testbench Foundations', weeks: 'Weeks 1–5', topics: ['Classes, inheritance, polymorphism & parameterized mailboxes', 'Virtual interfaces, clocking blocks & race-free sampling', 'Layered testbench architecture'] },
          { module: 'Module 2: Constrained Randomization & Coverage', weeks: 'Weeks 6–10', topics: ['rand/randc, constraint blocks, inline & soft constraints', 'Covergroups, cross coverage & coverage-driven closure', 'Directed vs random regression debugging'] },
          { module: 'Module 3: SystemVerilog Assertions (SVA)', weeks: 'Weeks 11–14', topics: ['Immediate vs concurrent assertions', 'Sequences, implications (|->, |=>), and protocol checkers', 'Formal-friendly assertion patterns'] },
          { module: 'Module 4: UVM & Python Verification (cocotb / pyuvm)', weeks: 'Weeks 15–22', topics: ['UVM phases, factory, config_db, TLM ports & analysis FIFOs', 'Drivers, monitors, agents, scoreboards & RAL basics', 'Modern cocotb & pyuvm verification flows'] },
          { module: 'Module 5: Flagship Capstone — I2C Verification IP', weeks: 'Weeks 23–28', topics: ['Multi-master arbitration, clock stretching & 7/10-bit addressing', 'Protocol checker assertions & bug-injection hunt', 'Coverage signoff report & GitHub VIP release'] }
        ]
      },
      {
        id: 'analog-design',
        code: 'COURSE 4 · 6–8 MONTHS',
        order_num: 4,
        title: 'Analog Circuit Design',
        duration: '6–8 Months',
        badge: 'Sky130 PDK',
        summary: 'Transistor basics, amplifiers, biasing, op-amps and schematic-to-layout with ngspice, Xschem, Magic and KLayout.',
        tools: 'ngspice, Xschem, Magic, KLayout, Sky130 PDK',
        capstone_title: 'Two-Stage CMOS Miller Op-Amp (Sky130)',
        capstone_summary: 'Full schematic-to-GDSII flow on the SkyWater 130nm PDK including DC/AC/transient corners, DRC/LVS clean layout, and parasitic extraction (PEX) post-layout simulation.',
        next_batch: 'February 2, 2027',
        schedule: 'Wed & Fri · 8:00 PM IST + Layout Clinic',
        fee_inr: 20999,
        syllabus: [
          { module: 'Module 1: MOSFET Physics & gm/Id Methodology', weeks: 'Weeks 1–5', topics: ['Square-law vs short-channel MOSFET behavior', 'Small-signal models, body effect & channel-length modulation', 'gm/Id characterization in ngspice using Sky130'] },
          { module: 'Module 2: Single-Stage Amplifiers & Current Mirrors', weeks: 'Weeks 6–11', topics: ['CS, CG, CD stages, cascode gain boosting', 'Simple, cascode, and wide-swing current mirrors', 'Frequency response, Miller theorem & pole-zero analysis'] },
          { module: 'Module 3: Differential Pairs & Biasing', weeks: 'Weeks 12–16', topics: ['CMRR, PSRR, input common-mode range', 'Constant-gm and bandgap reference concepts', 'Noise analysis (thermal & flicker) and mismatch'] },
          { module: 'Module 4: Op-Amps, Stability & Compensation', weeks: 'Weeks 17–21', topics: ['Two-stage & folded-cascode op-amp design', 'Phase margin, Miller compensation & RHP zero nulling', 'PVT corner & Monte Carlo verification'] },
          { module: 'Module 5: Analog Layout & Sky130 Signoff', weeks: 'Weeks 22–28', topics: ['Common-centroid matching, dummy fingers & guard rings', 'Xschem -> Magic layout -> DRC/LVS in KLayout', 'Post-layout PEX simulation & datasheet signoff'] }
        ]
      }
    ];

    for (const c of courses) {
      insertCourse.run(
        c.id, c.code, c.order_num, c.title, c.duration, c.badge, c.summary,
        c.tools, c.capstone_title, c.capstone_summary, c.next_batch, c.schedule,
        c.fee_inr, JSON.stringify(c.syllabus)
      );
    }
  }

  const subjectCount = db.prepare('SELECT COUNT(*) AS count FROM ece_subjects').get().count;
  if (subjectCount === 0) {
    const insertSub = db.prepare(`
      INSERT INTO ece_subjects (year, semester, code, title, credits, topics_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const subjects = [
      // Year 1 (6)
      [1, 1, 'ECE101', 'Basic Electrical Engineering', 4, ['DC/AC circuit laws', 'Thevenin & Norton theorems', 'Three-phase systems & transformers']],
      [1, 1, 'ECE102', 'Engineering Mathematics I (Linear Algebra & Calculus)', 4, ['Matrices & eigenvalues', 'Vector calculus', 'Differential equations for circuits']],
      [1, 1, 'ECE103', 'Semiconductor Physics & Materials', 3, ['Energy bands & Fermi levels', 'Carrier drift & diffusion', 'PN junction electrostatics']],
      [1, 2, 'ECE104', 'Electronic Devices & Circuits Foundation', 4, ['Diode rectifiers & clippers', 'BJT & MOSFET terminal characteristics', 'Load-line analysis & biasing']],
      [1, 2, 'ECE105', 'C Programming for Embedded Hardware', 3, ['Pointers & bitwise operations', 'Memory-mapped I/O basics', 'Data structures for firmware']],
      [1, 2, 'ECE106', 'Engineering Mathematics II (Transforms & Probability)', 4, ['Laplace & Fourier transforms', 'Random variables & distributions', 'Noise modeling foundations']],
      // Year 2 (6)
      [2, 3, 'ECE201', 'Network Theory & Synthesis', 4, ['Two-port parameters (Z, Y, ABCD, S)', 'Transient RL/RC/RLC response', 'Resonance & passive filter synthesis']],
      [2, 3, 'ECE202', 'Digital Logic Design', 4, ['Boolean minimization & K-maps', 'Combinational MSI blocks', 'Sequential FSMs & counters']],
      [2, 3, 'ECE203', 'Signals & Systems', 4, ['LTI systems & convolution', 'Continuous & discrete Fourier series', 'Sampling theorem & Z-transform']],
      [2, 4, 'ECE204', 'Analog Electronic Circuits', 4, ['Small-signal BJT/MOSFET amplifiers', 'Feedback topologies & oscillators', 'Operational amplifier applications']],
      [2, 4, 'ECE205', 'Electromagnetic Fields & Waves', 3, ['Maxwell equations & wave propagation', 'Transmission lines & Smith chart', 'Waveguides & impedance matching']],
      [2, 4, 'ECE206', 'Computer Organization & Architecture', 4, ['RISC-V / MIPS ISA', 'Single-cycle & pipelined datapaths', 'Cache hierarchy & virtual memory']],
      // Year 3 (6)
      [3, 5, 'ECE301', 'Microprocessors & Microcontrollers', 4, ['ARM Cortex-M / 8086 architecture', 'Interrupts, timers & DMA', 'SPI, I2C & UART interfacing']],
      [3, 5, 'ECE302', 'Digital Signal Processing', 4, ['DFT, FFT & windowing', 'FIR & IIR filter design', 'Fixed-point quantization effects']],
      [3, 5, 'ECE303', 'Control Systems Engineering', 4, ['Transfer functions & block reduction', 'Root locus, Bode & Nyquist plots', 'State-space & PID design']],
      [3, 6, 'ECE304', 'CMOS VLSI Design', 4, ['CMOS inverter VTC & delay', 'Logical effort & dynamic logic', 'SRAM/DRAM & floorplanning basics']],
      [3, 6, 'ECE305', 'Analog & Digital Communication', 4, ['AM/FM & superheterodyne receivers', 'PCM, BPSK, QAM modulation', 'Error control coding & SNR']],
      [3, 6, 'ECE306', 'HDL & FPGA Prototyping', 3, ['Synthesisable Verilog modeling', 'FPGA LUT/BRAM/DSP architecture', 'Timing closure & constraints']],
      // Year 4 (6)
      [4, 7, 'ECE401', 'Analog IC Design', 4, ['Current mirrors & differential amps', 'Op-amp compensation & stability', 'Bandgap references & layout matching']],
      [4, 7, 'ECE402', 'ASIC Verification & SystemVerilog', 4, ['Layered SV testbenches', 'Constrained random & coverage', 'Assertion-based verification']],
      [4, 7, 'ECE403', 'Embedded Real-Time Systems (RTOS)', 3, ['Task scheduling & mutexes', 'Bare-metal driver architecture', 'Low-power sleep modes']],
      [4, 8, 'ECE404', 'Static Timing Analysis & Physical Design', 4, ['Setup/hold, OCV & clock trees', 'Placement, CTS & routing flow', 'DRC/LVS & IR-drop checks']],
      [4, 8, 'ECE405', 'Design for Testability (DFT)', 3, ['Fault models & ATPG', 'Scan chains & boundary scan (JTAG)', 'Memory BIST architectures']],
      [4, 8, 'ECE406', 'Low-Power VLSI & SoC Architecture', 3, ['Clock gating & power domains (UPF)', 'AMBA AXI/APB bus fabrics', 'Capstone SoC integration']]
    ];
    for (const s of subjects) {
      insertSub.run(s[0], s[1], s[2], s[3], s[4], JSON.stringify(s[5]));
    }
  }

  const projectCount = db.prepare('SELECT COUNT(*) AS count FROM projects').get().count;
  if (projectCount === 0) {
    const insertProject = db.prepare(`
      INSERT INTO projects (id, track_label, course_id, title, summary, specs_json, deliverables_json, code_snippet)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertProject.run(
      'spi-controller',
      'RTL Design Project',
      'rtl-design',
      'SPI Controller',
      'A complete synthesisable controller design that students build, lint, and test.',
      JSON.stringify([
        { label: 'Host Interface', value: 'AMBA APB v2.0 Slave (32-bit registers)' },
        { label: 'SPI Modes', value: 'All 4 modes (CPOL 0/1, CPHA 0/1), MSB/LSB first' },
        { label: 'Buffering', value: 'Parameterizable 8-deep TX & RX FIFOs with status flags' },
        { label: 'Signoff Tools', value: 'Verilator --lint-only clean · Yosys Sky130 synth' }
      ]),
      JSON.stringify([
        'Synthesisable SystemVerilog RTL (spi_top, spi_apb_if, spi_shift_engine, sync_fifo)',
        'Self-checking testbench with loopback & multi-slave chip-select stress tests',
        'SDC timing constraint file & Yosys cell-area synthesis report',
        'Waveform-annotated architecture README on GitHub'
      ]),
      `// Excerpt: Synthesisable SPI Shift Engine (CPOL/CPHA configurable)
always_ff @(posedge clk or negedge rst_n) begin
  if (!rst_n) begin
    sclk_q    <= cpol_i;
    bit_cnt_q <= 3'd0;
    shifter_q <= 8'h00;
  end else if (active_q && sclk_tick_i) begin
    sclk_q <= ~sclk_q;
    if (sample_edge) begin
      shifter_q <= {shifter_q[6:0], miso_i};
      bit_cnt_q <= bit_cnt_q + 3'd1;
    end
  end
end`
    );

    insertProject.run(
      'i2c-vip',
      'Verification Project',
      'design-verification',
      'I2C Verification IP',
      'Reusable verification IP with constrained-random tests and protocol coverage.',
      JSON.stringify([
        { label: 'Methodology', value: 'UVM 1.2 & pyuvm/cocotb dual-compatible architecture' },
        { label: 'Protocol Features', value: '7-bit & 10-bit addressing, repeated START, clock stretching, arbitration loss' },
        { label: 'Checkers', value: '18 concurrent SVA assertions for SDA/SCL setup-hold & START/STOP rules' },
        { label: 'Closure Target', value: '100% functional covergroup closure across 200+ random seeds' }
      ]),
      JSON.stringify([
        'Reusable UVM I2C Agent (Master/Slave driver, passive bus monitor, sequencer)',
        'Constrained-random sequence library + NACK/arbitration fault-injection suite',
        'SVA protocol monitor package & HTML functional coverage report',
        'CI regression script ready for GitHub Actions + EDA Playground link'
      ]),
      `// Excerpt: SVA Checker — SDA must remain stable while SCL is high
property p_i2c_data_stable;
  @(posedge clk) disable iff (!rst_n)
  (scl === 1'b1 && !$rose(scl)) |-> ($stable(sda) || start_cond || stop_cond);
endproperty
assert_i2c_data_stable: assert property (p_i2c_data_stable)
  else $error("I2C Protocol Violation: SDA transitioned while SCL high");`
    );
  }

  const certCount = db.prepare('SELECT COUNT(*) AS count FROM certificates').get().count;
  if (certCount === 0) {
    const insertCert = db.prepare(`
      INSERT INTO certificates (certificate_id, student_name, course_id, course_title, project_title, grade, issued_date, instructor, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const certs = [
      ['EVI-2026-RTL-1042', 'Aarav Chatterjee', 'rtl-design', 'RTL Design', 'SPI Controller', 'Distinction (96%)', '2026-10-18', 'Swarnava Ghosh', 'verified'],
      ['EVI-2026-DV-2089', 'Meera Krishnan', 'design-verification', 'Design Verification', 'I2C Verification IP', 'Distinction (94%)', '2026-11-04', 'Swarnava Ghosh', 'verified'],
      ['EVI-2026-DIG-0815', 'Rohan Kulkarni', 'digital-design', 'Digital Design Circuits', 'Pipelined Traffic & UART Controller', 'Merit (89%)', '2026-09-22', 'Swarnava Ghosh', 'verified'],
      ['EVI-2026-ANA-3104', 'Ananya Deshmukh', 'analog-design', 'Analog Circuit Design', 'Two-Stage CMOS Miller Op-Amp (Sky130)', 'Distinction (95%)', '2026-11-29', 'Swarnava Ghosh', 'verified']
    ];
    for (const c of certs) {
      insertCert.run(...c);
    }
  }

  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (name, email, phone, role, password_hash)
      VALUES (?, ?, ?, ?, ?)
    `);
    const studentInfo = insertUser.run('Aarav Chatterjee', 'student@electronicsvlsi.edu', '+91 98300 11223', 'student', hashPassword('vlsi2026'));
    insertUser.run('Swarnava Ghosh', 'faculty@electronicsvlsi.edu', '+91 75969 50964', 'faculty', hashPassword('faculty2026'));

    db.prepare(`
      INSERT INTO enrollments (user_id, student_name, email, phone, track_type, course_id, batch_preference, include_career_addons, status, progress_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      studentInfo.lastInsertRowid,
      'Aarav Chatterjee',
      'student@electronicsvlsi.edu',
      '+91 98300 11223',
      'flagship',
      'rtl-design',
      'January 19, 2027 · Tue & Thu 8:00 PM IST',
      1,
      'active',
      JSON.stringify([0, 1])
    );

    db.prepare(`
      INSERT INTO demo_bookings (name, email, phone, course_interest, preferred_slot, message, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      'Priya Nair',
      'priya.nair@example.com',
      '+91 98765 43210',
      'Design Verification',
      'This Saturday · 6:00 PM IST',
      'Interested in transitioning from embedded firmware to UVM verification.',
      'confirmed'
    );
  }

  // Ensure Admin account exists (even when upgrading an existing DB)
  const adminExists = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@electronicsvlsi.edu');
  if (!adminExists) {
    db.prepare(`
      INSERT INTO users (name, email, phone, role, password_hash)
      VALUES (?, ?, ?, 'admin', ?)
    `).run('Institute Admin', 'admin@electronicsvlsi.edu', '+91 75969 50964', hashPassword('admin2026'));
  }

  const announcementCount = db.prepare('SELECT COUNT(*) AS count FROM announcements').get().count;
  if (announcementCount === 0) {
    let flyerPath = null;
    let notesPath = null;

    if (uploadsDir) {
      const flyerFile = 'seed-vlsi-roadmap-flyer.svg';
      const notesFile = 'seed-rtl-synthesis-notes.txt';
      const flyerFull = path.join(uploadsDir, flyerFile);
      const notesFull = path.join(uploadsDir, notesFile);

      if (!fs.existsSync(flyerFull)) {
        fs.writeFileSync(flyerFull, `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
  <rect width="800" height="450" fill="#FBEFF1"/>
  <rect width="800" height="12" fill="#C41230"/>
  <rect x="40" y="42" width="180" height="28" rx="4" fill="#C41230"/>
  <text x="54" y="61" font-family="Arial, sans-serif" font-size="13" font-weight="bold" fill="#FFFFFF">NEW COHORT · JAN 2027</text>
  <text x="40" y="122" font-family="Arial, sans-serif" font-size="36" font-weight="bold" fill="#1E1A1B">The Ultimate VLSI Roadmap</text>
  <text x="40" y="160" font-family="Arial, sans-serif" font-size="18" fill="#5C403F">Digital Design · RTL Design · Design Verification · Analog (Sky130)</text>
  <rect x="40" y="196" width="220" height="145" rx="8" fill="#FFFFFF" stroke="#E4BDBC"/>
  <text x="58" y="230" font-family="Arial, sans-serif" font-size="14" font-weight="bold" fill="#C41230">OPEN TOOLS</text>
  <text x="58" y="258" font-family="Arial, sans-serif" font-size="14" fill="#1E1A1B">• Icarus Verilog &amp; GTKWave</text>
  <text x="58" y="284" font-family="Arial, sans-serif" font-size="14" fill="#1E1A1B">• Yosys &amp; Verilator</text>
  <text x="58" y="310" font-family="Arial, sans-serif" font-size="14" fill="#1E1A1B">• cocotb, UVM &amp; Sky130 PDK</text>
  <rect x="285" y="196" width="220" height="145" rx="8" fill="#8E0C22"/>
  <text x="303" y="230" font-family="Arial, sans-serif" font-size="14" font-weight="bold" fill="#FBEFF1">CAPSTONES</text>
  <text x="303" y="258" font-family="Arial, sans-serif" font-size="14" fill="#FFFFFF">• SPI Controller (RTL)</text>
  <text x="303" y="284" font-family="Arial, sans-serif" font-size="14" fill="#FFFFFF">• I2C Verification IP</text>
  <text x="303" y="310" font-family="Arial, sans-serif" font-size="14" fill="#FFFFFF">• Two-Stage Miller Op-Amp</text>
  <rect x="530" y="196" width="230" height="145" rx="8" fill="#FFFFFF" stroke="#E4BDBC"/>
  <text x="548" y="230" font-family="Arial, sans-serif" font-size="14" font-weight="bold" fill="#C41230">FREE ADD-ONS</text>
  <text x="548" y="258" font-family="Arial, sans-serif" font-size="14" fill="#1E1A1B">• ATS Resume Review</text>
  <text x="548" y="284" font-family="Arial, sans-serif" font-size="14" fill="#1E1A1B">• GitHub &amp; LinkedIn Audit</text>
  <text x="548" y="310" font-family="Arial, sans-serif" font-size="14" fill="#1E1A1B">• Mock Interviews</text>
  <text x="40" y="405" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#C41230">Electronics VLSI Institute · +91 7596 950 964 · admissions@electronicsvlsi.edu</text>
</svg>`, 'utf8');
      }

      if (!fs.existsSync(notesFull)) {
        fs.writeFileSync(notesFull, `ELECTRONICS VLSI INSTITUTE — RTL SYNTHESIS & CDC QUICK NOTES
================================================================

1. Synthesisable SystemVerilog Golden Rules
   - Use always_comb for combinational logic; assign defaults at the top to prevent latches.
   - Use always_ff @(posedge clk or negedge rst_n) with non-blocking (<=) assignments only.
   - Never mix blocking (=) and non-blocking (<=) on the same variable.

2. Clock Domain Crossing (CDC) Checklist
   - Single-bit control signal: 2-FF or 3-FF synchronizer (no combinational logic before first FF).
   - Multi-bit bus: Gray-coded asynchronous FIFO or handshake-qualified mux synchronizer.
   - Reset: Asynchronous assert, synchronous deassert per destination clock domain.

3. Verilator & Yosys Pre-Signoff Commands
   verilator --lint-only -Wall -Werror-WIDTH -Werror-UNOPTFLAT spi_top.sv
   yosys -p "read_verilog -sv spi_top.sv; synth -top spi_top; stat"
`, 'utf8');
      }

      flyerPath = `/uploads/${flyerFile}`;
      notesPath = `/uploads/${notesFile}`;
    }

    const insertAnnouncement = db.prepare(`
      INSERT INTO announcements (title, category, body, attachment_name, attachment_path, attachment_mime, pinned, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertAnnouncement.run(
      'January 2027 Cohort Admissions Open — Official Roadmap Flyer',
      'Flyer',
      'Registrations are open for Digital Design Circuits, RTL Design, Design Verification, and Analog Circuit Design. Download or preview the batch overview flyer below.',
      'vlsi-roadmap-flyer.svg',
      flyerPath,
      'image/svg+xml',
      1,
      'Institute Admin'
    );

    insertAnnouncement.run(
      'RTL Synthesis & Clock Domain Crossing Quick Reference Notes',
      'Notes',
      'Free study notes for demo attendees covering always_comb/always_ff rules, CDC synchronizers, and Verilator/Yosys signoff commands.',
      'rtl-synthesis-notes.txt',
      notesPath,
      'text/plain',
      0,
      'Institute Admin'
    );
  }
}

module.exports = {
  initDatabase,
  hashPassword,
  verifyPassword
};
