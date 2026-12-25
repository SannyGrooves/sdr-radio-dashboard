/*!
 * webrtlsdr 3.0.7 (RTL-SDR low-level driver part) - https://github.com/jtarrio/webrtlsdr
 * Copyright 2024 Jacobo Tarrio Barreiro. Licensed under the Apache License, Version 2.0
 * (see LICENSE-webrtlsdr.txt and NOTICE-webrtlsdr.txt in this folder).
 * Vendored as one ES module: the dist/*.js files of @jtarrio/webrtlsdr@3.0.7 (npm) concatenated
 * in dependency order; only import lines, 'export' keywords and source-map comments were removed.
 */

// ---- errors.js ----
// Copyright 2024 Jacobo Tarrio Barreiro. All rights reserved.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
class RadioError extends Error {
    constructor(message, typeOrOptions, options) {
        super(message, options !== undefined
            ? options
            : typeof typeOrOptions === "object"
                ? typeOrOptions
                : undefined);
        if (typeof typeOrOptions === "number") {
            this.type = typeOrOptions;
            this.name = `RadioError.${RadioErrorType[typeOrOptions]}`;
        }
    }
    type;
}
var RadioErrorType;
(function (RadioErrorType) {
    RadioErrorType[RadioErrorType["NoUsbSupport"] = 0] = "NoUsbSupport";
    RadioErrorType[RadioErrorType["NoDeviceSelected"] = 1] = "NoDeviceSelected";
    RadioErrorType[RadioErrorType["UnsupportedDevice"] = 2] = "UnsupportedDevice";
    RadioErrorType[RadioErrorType["UsbTransferError"] = 3] = "UsbTransferError";
    RadioErrorType[RadioErrorType["TunerError"] = 4] = "TunerError";
})(RadioErrorType || (RadioErrorType = {}));

// ---- rtlsdr/rtldevice.js ----
// Copyright 2024 Jacobo Tarrio Barreiro. All rights reserved.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.
/** Direct sampling modes. */
var DirectSampling;
(function (DirectSampling) {
    /** No direct sampling. */
    DirectSampling[DirectSampling["Off"] = 0] = "Off";
    /** I channel. */
    DirectSampling[DirectSampling["I"] = 1] = "I";
    /** Q channel. */
    DirectSampling[DirectSampling["Q"] = 2] = "Q";
})(DirectSampling || (DirectSampling = {}));

// ---- rtlsdr/rtlcom.js ----
// Copyright 2024 Jacobo Tarrio Barreiro. All rights reserved.
// Copyright 2013 Google Inc. All rights reserved.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/** Low-level communications with the RTL2832U-base dongle. */
class RtlCom {
    constructor(device) {
        this.device = device;
    }
    device;
    /** Set in the control messages' index field for write operations. */
    static WRITE_FLAG = 0x10;
    /** Claims the USB control interface. */
    async claimInterface() {
        try {
            await this.device.claimInterface(0);
        }
        catch (e) {
            throw new RadioError("Could not connect to the RTL-SDR stick. Are you using it in another application?", RadioErrorType.UsbTransferError, { cause: e });
        }
    }
    /** Releases the USB control interface. */
    async releaseInterface() {
        await this.device.releaseInterface(0);
    }
    /** Returns branding information. */
    getBranding() {
        return {
            manufacturer: this.device.manufacturerName,
            model: this.device.productName,
        };
    }
    /**
     * Writes to a USB control register.
     * @param address The register's address.
     * @param value The value to write.
     * @param length The number of bytes this value uses.
     */
    async setUsbReg(address, value, length) {
        await this._setReg(0x100, address, value, length);
    }
    /**
     * Writes to a 8051 system register.
     * @param address The register's address.
     * @param value The value to write.
     */
    async setSysReg(address, value) {
        await this._setReg(0x200, address, value, 1);
    }
    /**
     * Reads from a 8051 system register.
     * @param address The register's address.
     * @returns The value that was read.
     */
    async getSysReg(address) {
        return this._getReg(0x200, address, 1);
    }
    /**
     * Writes a value into a demodulator register.
     * @param page The register page number.
     * @param addr The register's address.
     * @param value The value to write.
     * @param len The width in bytes of this value.
     * @returns a promise that resolves the value that was read back from the register.
     */
    async setDemodReg(page, addr, value, len) {
        await this._setRegBuffer(page, (addr << 8) | 0x20, this._numberToBuffer(value, len, true));
        return this._getReg(0x0a, 0x0120, 1);
    }
    /**
     * Reads a value from an I2C register.
     * @param addr The device's address.
     * @param reg The register number.
     * @returns a promise that resolves to the value in the register.
     */
    async getI2CReg(addr, reg) {
        await this._setRegBuffer(0x600, addr, new Uint8Array([reg]).buffer);
        return this._getReg(0x600, addr, 1);
    }
    /**
     * Writes a value to an I2C register.
     * @param addr The device's address.
     * @param reg The register number.
     * @param value The value to write.
     */
    async setI2CReg(addr, reg, value) {
        await this._setRegBuffer(0x600, addr, new Uint8Array([reg, value]).buffer);
    }
    /**
     * Reads a buffer from a series of I2C registers.
     * @param addr The device's address.
     * @param reg The first register's number.
     * @param len The number of bytes to read.
     * @returns a promise that resolves to the read buffer.
     */
    async getI2CRegBuffer(addr, reg, len) {
        await this._setRegBuffer(0x600, addr, new Uint8Array([reg]).buffer);
        return this._getRegBuffer(0x600, addr, len);
    }
    /**
     * Writes a buffer to a series of I2C registers.
     * @param addr The device's address.
     * @param reg The first register's number.
     * @param values The values to write.
     */
    async setI2CRegBuffer(addr, reg, values) {
        let payload = new Uint8Array(8);
        for (let i = 0; i < values.length; i += 7) {
            let chunk = values.subarray(i, i + 7);
            payload[0] = reg + i;
            payload.set(chunk, 1);
            await this._setRegBuffer(0x600, addr, payload.subarray(0, chunk.length + 1).buffer);
        }
    }
    async setGpioOutput(gpio) {
        gpio = 1 << gpio;
        // SYS_GPIO_DIR (0x3004): Clear bit to set direction to output
        let r = await this.getSysReg(0x3004);
        await this.setSysReg(0x3004, r & ~gpio);
        // SYS_GPIO_OUT_EN (0x3003): Set bit to enable output driver
        r = await this.getSysReg(0x3003);
        await this.setSysReg(0x3003, r | gpio);
    }
    async setGpioBit(gpio, val) {
        gpio = 1 << gpio;
        // SYS_GPIO_OUT_VAL (0x3001): Set or clear bit to drive pin high or low
        let r = await this.getSysReg(0x3001);
        r = val ? r | gpio : r & ~gpio;
        await this.setSysReg(0x3001, r);
    }
    /**
     * Does a bulk transfer from the device.
     * @param length The number of bytes to read.
     * @returns a promise that resolves to the data that was read.
     */
    async getSamples(length) {
        let result = await this.device.transferIn(1, length);
        if (result.status == "ok")
            return result.data.buffer;
        if (result.status == "stall") {
            await this.device.clearHalt("in", 1);
            return new ArrayBuffer(length);
        }
        throw new RadioError(`USB bulk read failed length 0x${length.toString(16)} status=${result.status}`, RadioErrorType.UsbTransferError);
    }
    /**
     * Opens the I2C repeater.
     * To avoid interference, the tuner is usually disconnected from the I2C bus.
     * With the repeater open, the tuner can receive I2C messages.
     */
    async openI2C() {
        // Demod Page 1, Reg 0x01: Set [3] IIC_REPEAT (0x18)
        await this.setDemodReg(1, 1, 0x18, 1);
    }
    /** Closes the I2C repeater. */
    async closeI2C() {
        // Demod Page 1, Reg 0x01: Clear [3] IIC_REPEAT (0x10)
        await this.setDemodReg(1, 1, 0x10, 1);
    }
    /** Closes the connection. */
    async close() {
        await this.device.close();
    }
    /**
     * Writes a value into a dongle's register.
     * @param block The register's block number.
     * @param reg The register number.
     * @param value The value to write.
     * @param length The width in bytes of this value.
     */
    async _setReg(block, reg, value, length) {
        try {
            await this._writeCtrlMsg(reg, block | RtlCom.WRITE_FLAG, this._numberToBuffer(value, length));
        }
        catch (e) {
            throw new RadioError(`setReg failed block=0x${block.toString(16)} reg=${reg.toString(16)} value=${value.toString(16)} length=${length}`, RadioErrorType.UsbTransferError, { cause: e });
        }
    }
    /**
     * Reads a value from a dongle's register.
     * @param block The register's block number.
     * @param reg The register number.
     * @param length The width in bytes of the value to read.
     * @returns a promise that resolves to the decoded value.
     */
    async _getReg(block, reg, length) {
        try {
            return this._bufferToNumber(await this._readCtrlMsg(reg, block, length));
        }
        catch (e) {
            throw new RadioError(`getReg failed block=0x${block.toString(16)} reg=${reg.toString(16)} length=${length}`, RadioErrorType.UsbTransferError, { cause: e });
        }
    }
    /**
     * Writes a buffer into a dongle's register.
     * @param block The register's block number.
     * @param reg The register number.
     * @param buffer The buffer to write.
     */
    async _setRegBuffer(block, reg, buffer) {
        try {
            await this._writeCtrlMsg(reg, block | RtlCom.WRITE_FLAG, buffer);
        }
        catch (e) {
            throw new RadioError(`setRegBuffer failed block=0x${block.toString(16)} reg=${reg.toString(16)}`, RadioErrorType.UsbTransferError, { cause: e });
        }
    }
    /**
     * Reads a buffer from a dongle's register.
     * @param block The register's block number.
     * @param reg The register number.
     * @param length The length in bytes of the buffer to read.
     * @returns a Promise that resolves to the read buffer.
     */
    async _getRegBuffer(block, reg, length) {
        try {
            return this._readCtrlMsg(reg, block, length);
        }
        catch (e) {
            throw new RadioError(`getRegBuffer failed block=0x${block.toString(16)} reg=${reg.toString(16)} length=${length}`, RadioErrorType.UsbTransferError, { cause: e });
        }
    }
    /**
     * Decodes a buffer as a little-endian number.
     * @param buffer The buffer to decode.
     * @returns The decoded number.
     */
    _bufferToNumber(buffer) {
        let len = buffer.byteLength;
        let dv = new DataView(buffer);
        if (len == 0) {
            return 0;
        }
        else if (len == 1) {
            return dv.getUint8(0);
        }
        else if (len == 2) {
            return dv.getUint16(0, true);
        }
        else if (len == 4) {
            return dv.getUint32(0, true);
        }
        throw new RadioError(`Cannot parse ${len}-byte number`, RadioErrorType.UsbTransferError);
    }
    /**
     * Encodes a number into a buffer.
     * @param value The number to encode.
     * @param len The number of bytes to encode into.
     * @param opt_bigEndian Whether to use a big-endian encoding.
     */
    _numberToBuffer(value, len, opt_bigEndian) {
        let buffer = new ArrayBuffer(len);
        let dv = new DataView(buffer);
        if (len == 1) {
            dv.setUint8(0, value);
        }
        else if (len == 2) {
            dv.setUint16(0, value, !opt_bigEndian);
        }
        else if (len == 4) {
            dv.setUint32(0, value, !opt_bigEndian);
        }
        else {
            throw new RadioError(`Cannot write ${len}-byte number`, RadioErrorType.UsbTransferError);
        }
        return buffer;
    }
    /**
     * Sends a USB control message to read from the device.
     * @param value The value field of the control message.
     * @param index The index field of the control message.
     * @param length The number of bytes to read.
     * @returns a promise that resolves to the read buffer.
     */
    async _readCtrlMsg(value, index, length) {
        let ti = {
            requestType: "vendor",
            recipient: "device",
            request: 0,
            value: value,
            index: index,
        };
        let result = await this.device.controlTransferIn(ti, Math.max(8, length));
        for (let i = 1; result.status == "stall" && i <= 5; ++i) {
            await new Promise(r => setTimeout(r, i * 5));
            result = await this.device.controlTransferIn(ti, Math.max(8, length));
        }
        if (result.status == "ok") {
            let d = result.data;
            return d.buffer.slice(d.byteOffset, d.byteOffset + length);
        }
        throw new RadioError(`USB read failed value=0x${value.toString(16)} index=0x${index.toString(16)} status=${result.status}`, RadioErrorType.UsbTransferError);
    }
    /**
     * Sends a USB control message to write to the device.
     * @param value The value field of the control message.
     * @param index The index field of the control message.
     * @param buffer The buffer to write to the device.
     */
    async _writeCtrlMsg(value, index, buffer) {
        let ti = {
            requestType: "vendor",
            recipient: "device",
            request: 0,
            value: value,
            index: index,
        };
        let result = await this.device.controlTransferOut(ti, buffer);
        for (let i = 1; result.status == "stall" && i <= 5; ++i) {
            await new Promise(r => setTimeout(r, i * 5));
            result = await this.device.controlTransferOut(ti, buffer);
        }
        if (result.status == "ok")
            return;
        throw new RadioError(`USB write failed value=0x${value.toString(16)} index=0x${index.toString(16)} status=${result.status}`, RadioErrorType.UsbTransferError);
    }
}

// ---- rtlsdr/r8xx.js ----
// Copyright 2024 Jacobo Tarrio Barreiro. All rights reserved.
// Copyright 2013 Google Inc. All rights reserved.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/** Standard configurations for the multiplexer in different frequency bands. */
const STD_MUX_CFGS = [
    [0, 0b1000, 0b00000010, 0b11011111],
    [50, 0b1000, 0b00000010, 0b10111110],
    [55, 0b1000, 0b00000010, 0b10001011],
    [60, 0b1000, 0b00000010, 0b01111011],
    [65, 0b1000, 0b00000010, 0b01101001],
    [70, 0b1000, 0b00000010, 0b01011000],
    [75, 0b0000, 0b00000010, 0b01000100],
    [90, 0b0000, 0b00000010, 0b00110100],
    [110, 0b0000, 0b00000010, 0b00100100],
    [140, 0b0000, 0b00000010, 0b00010100],
    [180, 0b0000, 0b00000010, 0b00010011],
    [250, 0b0000, 0b00000010, 0b00010001],
    [280, 0b0000, 0b00000010, 0b00000000],
    [310, 0b0000, 0b01000001, 0b00000000],
    [588, 0b0000, 0b01000000, 0b00000000],
    //      ^       ^^    ^^    ^^^^^^^^
    //      |       ||    ||    ||||++++- LPF (0000: highest)
    //      |       ||    ||    ++++- LPNF (0000: highest)
    //      |       ||    ++- RF filter (00: high, 01: med, 10: low)
    //      |       ++- tracking filter (01: bypass)
    //      +- open drain (1: low Z)
];
/** Operations on R820/R828/R860 style tuner chips. */
class R8xx {
    com;
    i2c;
    muxCfgs;
    vcoPowerRef;
    /** Frequency of the oscillator crystal. */
    static XTAL_FREQ = 28800000;
    /** Initial values for registers 0x05-0x1f. */
    static REGISTERS = [
        // Reg 0x05: [7] Loop-through off (1=off, 0=on), [6] Cable 1 LNA off, [5] LNA 1 power on (0=on, 1=off), [4] LNA gain auto (0=auto, 1=manual), [3:0] LNA manual gain 3
        0b10000011,
        // Reg 0x06: [7] Power detector 1 on (0=on, 1=off), [6] Power detector 3 narrowband on (0=on, 1=off), [5] Filter gain +3dB, [4] Mixer 6MHz filter on, [3] Cable 2 LNA off, [2:0] LNA bias power 2
        0b00110010,
        // Reg 0x07: [7] Mixer sideband lower (0=lower, 1=upper), [6] Mixer power on (1=on, 0=off), [5] Mixer current normal, [4] Mixer gain auto (1=auto, 0=manual), [3:0] Mixer manual gain 5
        0b01110101,
        // Reg 0x08: [7] Mixer buffer power on (1=on, 0=off), [6] Mixer buffer low current, [5:0] Image gain adjustment (IMR_G) 0
        0b11000000,
        // Reg 0x09: [7] IF filter power on (0=on, 1=off), [6] IF filter low current, [5:0] Image phase adjustment (IMR_P) 0
        0b01000000,
        // Reg 0x0a: [7] Channel filter power on (1=on, 0=off), [6:5] Filter power level 2, [4] Channel filter high Q, [3:0] Filter bandwidth fine tune 6
        0b11010110,
        // Reg 0x0b: [7:5] Filter bandwidth coarse tune 3, [4] Filter calibration trigger (0=idle), [3:0] High-pass filter corner 12
        0b01101100,
        // Reg 0x0c: [7] Fixed 1, [6] IF VGA power on (1=on, 0=off), [5] Fixed 1, [4] VGA gain mode (1=pin/auto, 0=manual), [3:0] VGA manual gain 5.5dB
        0b11110101,
        // Reg 0x0d: [7:4] LNA AGC power detector high threshold 0.94V, [3:0] Low threshold 0.64V
        0b01100011,
        // Reg 0x0e: [7:4] Mixer AGC power detector high threshold 1.04V, [3:0] Low threshold 0.84V
        0b01110101,
        // Reg 0x0f: [7] Filter extension widest off, [6:5] LDO voltage 3.0V, [4] Clock output off (0=on, 1=off), [3] Fixed 1, [2] Filter calibration clock off, [1] Internal AGC clock on, [0] Fixed 0
        0b01101000,
        // Reg 0x10: [7:5] PLL-to-mixer divider 3 (1/16), [4] PLL reference divider 1:1 (0=1:1, 1=1:2), [3] Crystal swing high (1=low, 0=high), [2] Fixed 1, [1:0] Internal crystal cap 0 pF
        0b01100100,
        // Reg 0x11: [7:6] PLL analog regulator 2.0V (10=2.0V, 00=off), [5:4] Charge pump bias 0, [3] Calibration bias 0, [2:0] Reference bias 3
        0b10000011,
        // Reg 0x12: [7:5] VCO core current level 4 (mid), [4] Fixed 0, [3] Sigma-delta modulator (SDM) dither/power (0=fractional-N on, 1=integer-N), [2:0] Fixed 0
        0b10000000,
        // Reg 0x13: [7:6] VCO control 0, [5:0] VCO frequency band 0
        0b00000000,
        // Reg 0x14: [7:6] Phase-splitter remainder SI = 0, [5:0] Integer divider word NI = 15
        0b00001111,
        // Reg 0x15: [7:0] SDM fractional division value low byte SDM_IN[8:1] = 0x00
        0b00000000,
        // Reg 0x16: [7:0] SDM fractional division value high byte SDM_IN[16:9] = 0xc0
        0b11000000,
        // Reg 0x17: [7:6] PLL digital regulator 1.8V 8mA (00=on, 11=off), [5:4] Prescaler 4/5 current 150uA, [3] Open-drain pin (0=high-Z, 1=low-Z), [2:0] Bias 0
        0b00110000,
        // Reg 0x18: [7:6] Ring VCO bias (01), [5] Ring power, [4] Image rejection bias, [3:0] Reserved (1000)
        0b01001000,
        // Reg 0x19: [7] RF filter power on (1=on, 0=off), [6:5] RF polyphase filter current normal (10), [4] AGC pin select (0=agc_in, 1=agc_in2), [3:0] Ring divider (1100)
        0b11001100,
        // Reg 0x1a: [7:6] Tracking filter bypass (01=bypass, 00=on), [5:4] AGC clock period 80ms (10), [3:2] PLL auto-tune clock 128kHz (00), [1:0] RF filter highest band (00)
        0b01100000,
        // Reg 0x1b: [7:4] Low-pass notch filter (LPNF) highest corner (0000), [3:0] Tracking filter low-pass (LPF) highest corner (0000)
        0b00000000,
        // Reg 0x1c: [7:4] Power detector 3 take-over point (TOP) 5, [3] Mixer discharge normal, [2] LNA power detector low discharge mode, [1:0] Reserved (00)
        0b01010100,
        // Reg 0x1d: [7:6] LNA narrow-band power detector bandwidth (10), [5:3] Power detector 1 TOP 5, [2:0] Power detector 2 TOP 6
        0b10101110,
        // Reg 0x1e: [7] Reserved 0, [6] Filter extension enable, [5] Channel filter extension at max LNA gain off, [4:0] LNA discharge current / PDET timing 10
        0b01001010,
        // Reg 0x1f: [7] Loop-through attenuation bypass (1=bypass, 0=enable), [6] Fixed 1, [5:0] Reserved 0
        0b11000000,
    ];
    /** A bit mask to reverse the bits in a byte. */
    static BIT_REVS = [
        0x0, 0x8, 0x4, 0xc, 0x2, 0xa, 0x6, 0xe, 0x1, 0x9, 0x5, 0xd, 0x3, 0xb, 0x7,
        0xf,
    ];
    /** This tuner's intermediate frequency. */
    static IF_FREQ = 3570000;
    /** The frequency of the oscillator crystal. */
    xtalFreq;
    /** Whether the PLL in the tuner is locked. */
    hasPllLock;
    /** Shadow registers 0x05-0x1f, for setting values using masks. */
    shadowRegs;
    /**
     * Checks if a R8xx tuner is present.
     */
    static async check(com, i2c) {
        await com.openI2C();
        let found = false;
        try {
            // Read Byte 0: Tuner chip ID (0x69 for Rafael Micro R82xx tuners)
            let data = await com.getI2CReg(i2c, 0);
            found = data == 0x69;
        }
        catch { }
        await com.closeI2C();
        return found;
    }
    /**
     * @param com The RTL communications object.
     * @param i2c The tuner's I2C address.
     * @param muxCfgs The tuner's multiplexer configurations.
     */
    constructor(com, i2c, muxCfgs, vcoPowerRef) {
        this.com = com;
        this.i2c = i2c;
        this.muxCfgs = muxCfgs;
        this.vcoPowerRef = vcoPowerRef;
        this.xtalFreq = R8xx.XTAL_FREQ;
        this.hasPllLock = false;
        this.shadowRegs = new Uint8Array(R8xx.REGISTERS);
    }
    /**
     * Sets the tuner's frequency.
     * @param freq The frequency to tune to.
     * @returns a promise that resolves to the actual tuned frequency.
     */
    async setFrequency(freq) {
        await this._setMux(freq + R8xx.IF_FREQ);
        let actual = await this._setPll(freq + R8xx.IF_FREQ);
        return actual - R8xx.IF_FREQ;
    }
    /** Starts the tuner. */
    async open() {
        // Demod Page 1, Reg 0xb1: [0] Disable Zero-IF input (low-IF mode), [1] Enable DC estimation, [3] Enable IQ compensation, [4] Enable IQ estimation
        await this.com.setDemodReg(1, 0xb1, 0b00011010, 1);
        // Demod Page 0, Reg 0x08: [7] Disable ADC_I, [6] Enable ADC_Q (tuner IF output is routed to Q ADC)
        await this.com.setDemodReg(0, 0x08, 0b01001101, 1);
        // Demod Page 1, Reg 0x15: [0] Inverted spectrum (matches lower-sideband low-IF mixing)
        await this.com.setDemodReg(1, 0x15, 0b00000001, 1);
        await this.com.openI2C();
        // Initialize tuner registers 0x05 through 0x1f with baseline configuration
        this.shadowRegs = new Uint8Array(R8xx.REGISTERS);
        await this.com.setI2CRegBuffer(this.i2c, 5, this.shadowRegs);
        await new Promise((r) => setTimeout(r, 5)); // Wait 5 msec before resuming initialization
        await this._initElectronics();
        await this.com.closeI2C();
    }
    /** Stops the tuner. */
    async close() {
        await this.com.openI2C();
        // Reg 0x06: [7] Power detector 1 off, [6] Power detector 3 narrowband off, [5] Filter gain +3dB, [4] Mixer 6MHz filter on, [2:0] LNA power 1
        await this._writeRegMask(0x06, 0b10110001, 0xff);
        // Reg 0x05: [7] Loop-through off, [5] LNA 1 power off, [4] LNA gain manual, [3:0] LNA manual gain 3
        await this._writeRegMask(0x05, 0b10110011, 0xff);
        // Reg 0x07: [6] Mixer power off, [5] Mixer normal current, [4] Mixer gain auto, [3:0] Mixer gain 10
        await this._writeRegMask(0x07, 0b00111010, 0xff);
        // Reg 0x08: [7] Mixer buffer power off, [6] Mixer buffer low current, [5:0] Image gain 0
        await this._writeRegMask(0x08, 0b01000000, 0xff);
        // Reg 0x09: [7] IF filter power off, [6] IF filter low current, [5:0] Image phase 0
        await this._writeRegMask(0x09, 0b11000000, 0xff);
        // Reg 0x0a: [7] Channel filter power off, [6:5] Filter power level 1, [3:0] Filter bandwidth 6
        await this._writeRegMask(0x0a, 0b00111010, 0xff);
        // Reg 0x0c: [6] IF VGA power off, [4] VGA gain controlled by pin, [3:0] VGA gain 5.5dB
        await this._writeRegMask(0x0c, 0b00110101, 0xff);
        // Reg 0x0f: [6:5] LDO 3.0V, [4] Clock output off, [1] Internal AGC clock on
        await this._writeRegMask(0x0f, 0b01101000, 0xff);
        // Reg 0x11: [7:6] PLL analog regulator off, [2:0] Reference bias 3
        await this._writeRegMask(0x11, 0b00000011, 0xff);
        // Reg 0x17: [7:6] PLL digital regulator off, [5:4] Prescaler current 150uA, [3] Open-drain high-Z
        await this._writeRegMask(0x17, 0b11110100, 0xff);
        // Reg 0x19: [7] RF filter power off, [4] AGC pin = agc_in
        await this._writeRegMask(0x19, 0b00001100, 0xff);
        await this.com.closeI2C();
    }
    /** Sets the tuner to automatic gain. */
    async setAutoGain() {
        // Reg 0x05: [4] LNA gain mode automatic (0 = auto AGC, 1 = manual)
        await this._writeRegMask(0x05, 0b00000000, 0b00010000);
        // Reg 0x07: [4] Mixer gain mode automatic (1 = auto AGC, 0 = manual)
        await this._writeRegMask(0x07, 0b00010000, 0b00010000);
        // Reg 0x0c: [4] IF VGA gain mode manual (0 = manual, 1 = pin), [3:0] IF VGA gain 26.5dB (code 11)
        await this._writeRegMask(0x0c, 0b00001011, 0b10011111);
    }
    /**
     * Sets the tuner's manual gain.
     * @param gain The tuner's gain, in dB.
     */
    async setManualGain(gain) {
        // Experimentally, LNA goes in 2.3dB steps, Mixer in 1.2dB steps.
        let fullsteps = Math.floor(gain / 3.5);
        let halfsteps = gain - 3.5 * fullsteps >= 2.3 ? 1 : 0;
        if (fullsteps < 0)
            fullsteps = 0;
        if (fullsteps > 15)
            fullsteps = 15;
        if (fullsteps == 15)
            halfsteps = 0;
        let lnaValue = fullsteps + halfsteps;
        let mixerValue = fullsteps;
        // Reg 0x05: [4] LNA gain mode manual (1 = manual, 0 = auto)
        await this._writeRegMask(0x05, 0b00010000, 0b00010000);
        // Reg 0x07: [4] Mixer gain mode manual (0 = manual, 1 = auto)
        await this._writeRegMask(0x07, 0b00000000, 0b00010000);
        // Reg 0x0c: [4] IF VGA gain mode manual (0 = manual), [3:0] IF VGA gain 16dB (code 8)
        await this._writeRegMask(0x0c, 0b00001000, 0b10011111);
        // Reg 0x05: [3:0] LNA manual gain code (0..15)
        await this._writeRegMask(0x05, lnaValue, 0b00001111);
        // Reg 0x07: [3:0] Mixer manual gain code (0..15)
        await this._writeRegMask(0x07, mixerValue, 0b00001111);
    }
    setXtalFrequency(xtalFreq) {
        this.xtalFreq = xtalFreq;
    }
    getIntermediateFrequency() {
        return R8xx.IF_FREQ;
    }
    getMinimumFrequency() {
        return R8xx.XTAL_FREQ;
    }
    /** Calibrates the filters. */
    async _calibrateFilter() {
        let firstTry = true;
        while (true) {
            // Reg 0x0b: [6:5] Set manual coarse filter bandwidth to narrowest
            await this._writeRegMask(0x0b, 0b01100000, 0b01100000);
            // Reg 0x0f: [2] Enable channel filter calibration clock
            await this._writeRegMask(0x0f, 0b00000100, 0b00000100);
            // Reg 0x10: [1:0] Set internal crystal load capacitance to 0 pF (no cap)
            await this._writeRegMask(0x10, 0b00000000, 0b00000011);
            await this._setPll(56000000);
            if (!this.hasPllLock) {
                throw new RadioError("PLL not locked -- cannot tune to the selected frequency.", RadioErrorType.TunerError);
            }
            // Reg 0x0b: [4] Trigger channel filter auto-calibration start
            await this._writeRegMask(0x0b, 0b00010000, 0b00010000);
            // Reg 0x0b: [4] Reset calibration start bit
            await this._writeRegMask(0x0b, 0b00000000, 0b00010000);
            // Reg 0x0f: [2] Disable channel filter calibration clock
            await this._writeRegMask(0x0f, 0b00000000, 0b00000100);
            let data = await this._readRegBuffer(0x00, 5);
            let arr = new Uint8Array(data);
            // Read Byte 4: [3:0] Measured filter capacitor calibration code
            let filterCap = arr[4] & 0b00001111;
            if (filterCap == 0b00001111) {
                filterCap = 0;
            }
            if (filterCap == 0 || !firstTry) {
                return filterCap;
            }
            firstTry = false;
        }
    }
    /**
     * Sets the multiplexer's frequency.
     * @param freq The frequency to set.
     */
    async _setMux(freq) {
        let freqMhz = freq / 1000000;
        let i;
        for (i = 0; i < this.muxCfgs.length - 1; ++i) {
            if (freqMhz < this.muxCfgs[i + 1][0]) {
                break;
            }
        }
        let cfg = this.muxCfgs[i];
        // Reg 0x17: [3] Open drain control (0 = low impedance, 1 = high-Z)
        await this._writeRegMask(0x17, cfg[1], 0b00001000);
        // Reg 0x1a: [7:6] Tracking filter bypass, [1:0] RF filter band selection
        await this._writeRegMask(0x1a, cfg[2], 0b11000011);
        // Reg 0x1b: [7:4] Low-pass notch filter (LPNF), [3:0] Low-pass filter (LPF)
        await this._writeRegMask(0x1b, cfg[3], 0b11111111);
        // Reg 0x10: [3] Crystal swing high, [1:0] Crystal load cap 0 pF
        await this._writeRegMask(0x10, 0b00000000, 0b00001011);
        // Reg 0x08: [5:0] Image gain calibration adjustment reset to 0
        await this._writeRegMask(0x08, 0b00000000, 0b00111111);
        // Reg 0x09: [5:0] Image phase calibration adjustment reset to 0
        await this._writeRegMask(0x09, 0b00000000, 0b00111111);
    }
    /**
     * Sets the PLL's frequency.
     * @param freq The frequency to set.
     * @returns a promise that resolves to the actual frequency set, or to 0 if the frequency is not achievable.
     */
    async _setPll(freq) {
        let pllRef = Math.floor(this.xtalFreq);
        // Reg 0x10: [4] PLL reference clock divider 1:1 (refdiv2 = 0)
        await this._writeRegMask(0x10, 0b00000000, 0b00010000);
        // Reg 0x1a: [3:2] PLL auto-tune clock rate 128 kHz during VCO configuration
        await this._writeRegMask(0x1a, 0b00000000, 0b00001100);
        // Reg 0x12: [7:5] VCO core current level 4 (mid)
        await this._writeRegMask(0x12, 0b10000000, 0b11100000);
        let divNum = Math.max(0, Math.min(6, Math.floor(Math.log(1770000000 / freq) / Math.LN2)));
        let mixDiv = 1 << (divNum + 1);
        let data = await this._readRegBuffer(0x00, 5);
        let arr = new Uint8Array(data);
        // Read Byte 4: [5:4] VCO fine tune bits
        let vcoFineTune = (arr[4] & 0x30) >> 4;
        if (vcoFineTune > this.vcoPowerRef) {
            divNum = Math.max(0, divNum - 1);
        }
        else if (vcoFineTune < this.vcoPowerRef) {
            divNum = Math.min(6, divNum + 1);
        }
        let vcoFreq = freq * mixDiv;
        let nint = Math.floor(vcoFreq / (2 * pllRef));
        let vcoFra = vcoFreq % (2 * pllRef);
        if (nint > 63) {
            this.hasPllLock = false;
            return 0;
        }
        let ni = Math.floor((nint - 13) / 4);
        let si = (nint - 13) % 4;
        let sdm = Math.min(65535, Math.floor((32768 * vcoFra) / pllRef));
        // Reg 0x10: [7:5] PLL to mixer divider (divNum: 0=1/2, 1=1/4, 2=1/8, 3=1/16, 4=1/32, 5=1/64)
        this._setRegMask(0x10, divNum << 5, 0b11100000);
        // Reg 0x12: [3] Sigma-delta dither/power (0 = fractional-N active, 1 = integer-N)
        this._setRegMask(0x12, vcoFra == 0 ? 0b1000 : 0b0000, 0b00001000);
        // Reg 0x14: [7:6] si (phase splitter 2-bit remainder), [5:0] ni (integer divider word)
        this._setRegMask(0x14, ni + (si << 6), 0b11111111);
        // Reg 0x15: SDM fractional division value low byte [8:1]
        this._setRegMask(0x15, sdm & 0xff, 0b11111111);
        // Reg 0x16: SDM fractional division value high byte [16:9]
        this._setRegMask(0x16, sdm >> 8, 0b11111111);
        // Write registers 0x10-0x16
        await this._writeRegs(0x10, 7);
        await this._getPllLock();
        // Reg 0x1a: [3:2] PLL auto-tune clock rate 8 kHz (settled operation)
        await this._writeRegMask(0x1a, 0b00001000, 0b00001000);
        return (2 * pllRef * (nint + sdm / 65536)) / mixDiv;
    }
    /**
     * Checks whether the PLL has achieved lock.
     */
    async _getPllLock() {
        let firstTry = true;
        while (true) {
            for (let i = 1; i <= 4; ++i) {
                let data = await this._readRegBuffer(0x00, 3);
                let arr = new Uint8Array(data);
                // Read Byte 2: [6] PLL lock status (1 = locked, 0 = not locked)
                if (arr[2] & 0b01000000) {
                    this.hasPllLock = true;
                    return;
                }
                // Wait 5, 10, 15, and 20 milliseconds before retrying.
                await new Promise((r) => setTimeout(r, i * 5));
            }
            if (!firstTry) {
                this.hasPllLock = false;
                return;
            }
            // Reg 0x12: [7:5] Boost VCO core current to level 3 (0b011) if lock failed on first attempt
            await this._writeRegMask(0x12, 0b01100000, 0b11100000);
            firstTry = false;
        }
    }
    /** Initializes all the components of the tuner. */
    async _initElectronics() {
        // Reg 0x0c: [3:0] IF variable gain amplifier (VGA) initial gain -12 dB
        await this._writeRegMask(0x0c, 0b00000000, 0b00001111);
        // Reg 0x13: [5:0] VCO frequency band 49 (0b110001)
        await this._writeRegMask(0x13, 0b00110001, 0b00111111);
        // Reg 0x1d: [5:3] Power detector 1 take-over point (TOP) 0
        await this._writeRegMask(0x1d, 0b00000000, 0b00111000);
        let filterCap = await this._calibrateFilter();
        // Reg 0x0a: [4] Channel filter high Q, [3:0] Channel filter fine tune bandwidth code
        await this._writeRegMask(0x0a, 0b00010000 | filterCap, 0b00011111);
        // Reg 0x0b: [7:5] Coarse filter bandwidth 3, [3:0] High-pass filter corner frequency 11
        await this._writeRegMask(0x0b, 0b01101011, 0b11101111);
        // Reg 0x07: [7] Mixer sideband selection (0 = lower, 1 = upper)
        await this._writeRegMask(0x07, 0b00000000, 0b10000000);
        // Reg 0x06: [5] Filter gain 0 dB, [4] Mixer 6 MHz channel filter enable
        await this._writeRegMask(0x06, 0b00010000, 0b00110000);
        // Reg 0x1e: [6] Filter extension enable, [5] Channel filter extension at maximum LNA gain
        await this._writeRegMask(0x1e, 0b01000000, 0b01100000);
        // Reg 0x05: [7] Loop-through amplifier power on (0 = on, 1 = off)
        await this._writeRegMask(0x05, 0b00000000, 0b10000000);
        // Reg 0x1f: [7] Loop-through attenuation enable
        await this._writeRegMask(0x1f, 0b00000000, 0b10000000);
        // Reg 0x0f: [7] Filter extension widest mode off
        await this._writeRegMask(0x0f, 0b00000000, 0b10000000);
        // Reg 0x19: [6:5] RF polyphase filter bias current minimum
        await this._writeRegMask(0x19, 0b01100000, 0b01100000);
        // Reg 0x1d: [7:6] LNA narrow-band power detector lowest bandwidth, [2:0] Power detector 2 TOP 5
        await this._writeRegMask(0x1d, 0b11100101, 0b11000111);
        // Reg 0x1c: [7:4] Power detector 3 TOP 4
        await this._writeRegMask(0x1c, 0b00100100, 0b11111000);
        // Reg 0x0d: [7:4] LNA AGC power detector high threshold 0.84V, [3:0] Low threshold 0.64V
        await this._writeRegMask(0x0d, 0b01010011, 0b11111111);
        // Reg 0x0e: [7:4] Mixer AGC power detector high threshold 1.04V, [3:0] Low threshold 0.84V
        await this._writeRegMask(0x0e, 0b01110101, 0b11111111);
        // Reg 0x05: [6] Cable 1 LNA off, [5] LNA 1 power on
        await this._writeRegMask(0x05, 0b00000000, 0b01100000);
        // Reg 0x06: [3] Cable 2 LNA off
        await this._writeRegMask(0x06, 0b00000000, 0b00001000);
        // Reg 0x11: [3] Analog calibration bias control
        await this._writeRegMask(0x11, 0b00111000, 0b00001000);
        // Reg 0x17: [5:4] Prescaler 4/5 bias current 150uA
        await this._writeRegMask(0x17, 0b00110000, 0b00110000);
        // Reg 0x0a: [6:5] Filter power level 2
        await this._writeRegMask(0x0a, 0b01000000, 0b01100000);
        // Reg 0x1d: [5:3] Power detector 1 TOP 0
        await this._writeRegMask(0x1d, 0b00000000, 0b00111000);
        // Reg 0x1c: [2] LNA power detector discharge mode normal
        await this._writeRegMask(0x1c, 0b00000000, 0b00000100);
        // Reg 0x06: [6] LNA power detector narrow band off
        await this._writeRegMask(0x06, 0b00000000, 0b01000000);
        // Reg 0x1a: [5:4] Internal AGC clock period 20 ms
        await this._writeRegMask(0x1a, 0b00110000, 0b00110000);
        // Reg 0x1d: [5:3] Power detector 1 TOP 3
        await this._writeRegMask(0x1d, 0b00011000, 0b00111000);
        // Reg 0x1c: [2] LNA power detector 1 low discharge mode
        await this._writeRegMask(0x1c, 0b00100100, 0b00000100);
        // Reg 0x1e: [4:0] LNA discharge current code 13
        await this._writeRegMask(0x1e, 0b00001101, 0b00011111);
        // Reg 0x1a: [5:4] Internal AGC clock period 80 ms
        await this._writeRegMask(0x1a, 0b00100000, 0b00110000);
    }
    /**
     * Reads a series of registers into a buffer.
     * @param addr The address of the first register to read.
     * @param length The number of registers to read.
     * @returns a promise that resolves to an ArrayBuffer with the data.
     */
    async _readRegBuffer(addr, length) {
        let data = await this.com.getI2CRegBuffer(this.i2c, addr, length);
        let buf = new Uint8Array(data);
        for (let i = 0; i < buf.length; ++i) {
            let b = buf[i];
            buf[i] = (R8xx.BIT_REVS[b & 0xf] << 4) | R8xx.BIT_REVS[b >> 4];
        }
        return buf.buffer;
    }
    /**
     * Writes a masked value into a register.
     * @param addr The address of the register to write into.
     * @param value The value to write.
     * @param mask A mask that specifies which bits to write.
     */
    async _writeRegMask(addr, value, mask) {
        let rc = this.shadowRegs[addr - 5];
        let val = (rc & ~mask) | (value & mask);
        this.shadowRegs[addr - 5] = val;
        await this.com.setI2CReg(this.i2c, addr, val);
    }
    /**
     * Writes a masked value into a register position in the shadow register buffer.
     * @param addr The address of the register to write into.
     * @param value The value to write.
     * @param mask A mask that specifies which bits to write.
     */
    _setRegMask(addr, value, mask) {
        let rc = this.shadowRegs[addr - 5];
        this.shadowRegs[addr - 5] = (rc & ~mask) | (value & mask);
    }
    /**
     * Writes a series of registers from the shadow register buffer.
     * @param addr The address of the first register to write.
     * @param length The number of registers to write.
     */
    async _writeRegs(addr, length) {
        let start = addr - 5;
        await this.com.setI2CRegBuffer(this.i2c, addr, this.shadowRegs.subarray(start, start + length));
    }
}

// ---- rtlsdr/r820t.js ----
// Copyright 2024 Jacobo Tarrio Barreiro. All rights reserved.
// Copyright 2013 Google Inc. All rights reserved.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/** Operations on the R820T tuner chip. */
class R820T extends R8xx {
    /**
     * Initializes the R820T tuner, if present.
     * @param com The RTL communications object.
     * @returns a promise that resolves to the tuner, or null if not present.
     */
    static async maybeInit(com) {
        let found = await R8xx.check(com, 0x34);
        if (!found)
            return null;
        let tuner = new R820T(com);
        await tuner.open();
        return tuner;
    }
    /**
     * @param com The RTL communications object.
     * @param xtalFreq The frequency of the oscillator crystal.
     */
    constructor(com) {
        super(com, 0x34, STD_MUX_CFGS, 2);
    }
}

// ---- rtlsdr/r828d.js ----
// Copyright 2024 Jacobo Tarrio Barreiro. All rights reserved.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/** Operations on the R828D tuner chip. */
class R828D extends R8xx {
    isRtlSdrBlogV4;
    /** Current input; 0=air, 1=cable1, 2=cable2. */
    input;
    /**
     * Initializes the R828D tuner, if present.
     * @param com The RTL communications object.
     * @returns a promise that resolves to the tuner, or null if not present.
     */
    static async maybeInit(com) {
        let found = await R8xx.check(com, 0x74);
        if (!found)
            return null;
        let { manufacturer, model } = com.getBranding();
        let isRtlSdrBlogV4 = manufacturer == "RTLSDRBlog" && model == "Blog V4";
        let tuner = new R828D(com, isRtlSdrBlogV4);
        await tuner.open();
        return tuner;
    }
    /**
     * @param com The RTL communications object.
     * @param xtalFreq The frequency of the oscillator crystal.
     */
    constructor(com, isRtlSdrBlogV4) {
        super(com, 0x74, isRtlSdrBlogV4 ? MUX_CFGS_RTLSDRBLOGV4 : STD_MUX_CFGS, 1);
        this.isRtlSdrBlogV4 = isRtlSdrBlogV4;
        this.input = -1;
    }
    async open() {
        await super.open();
        this.input = -1;
    }
    /**
     * Sets the tuner's frequency.
     * @param freq The frequency to tune to.
     * @returns a promise that resolves to the actual tuned frequency.
     */
    async setFrequency(freq) {
        let upconvert = 0;
        if (this.isRtlSdrBlogV4 && freq < 28800000) {
            upconvert = 28800000;
        }
        let actual = await super.setFrequency(freq + upconvert);
        if (this.isRtlSdrBlogV4) {
            // Input path on Blog V4:
            // - input 2 (HF): freq < 28.8 MHz (upconverted to 28.8-57.6 MHz via Cable 2 input)
            // - input 1 (VHF): 28.8 MHz <= freq < 250 MHz (via Cable 1 input)
            // - input 0 (UHF): freq >= 250 MHz (via Air input)
            let input = freq < 28800000 ? 2 : freq < 250000000 ? 1 : 0;
            if (this.input != input) {
                this.input = input;
                if (input == 0) {
                    // UHF: Cable 2 LNA off (0x06 [3]=0), Cable 1 LNA off & LNA 1 on (0x05 [6:5]=0b00)
                    await this._writeRegMask(0x06, 0x00, 0x08);
                    await this._writeRegMask(0x05, 0x00, 0x60);
                }
                else if (input == 1) {
                    // VHF: Cable 2 LNA off (0x06 [3]=0), Cable 1 LNA on (0x05 [6:5]=0b11)
                    await this._writeRegMask(0x06, 0x00, 0x08);
                    await this._writeRegMask(0x05, 0x60, 0x60);
                }
                else {
                    // HF: Cable 2 LNA on (0x06 [3]=1), Cable 1 LNA off (0x05 [6:5]=0b01)
                    await this._writeRegMask(0x06, 0x08, 0x08);
                    await this._writeRegMask(0x05, 0x20, 0x60);
                }
                // RTL2832U GPIO 5 controls the hardware upconverter (active low: 0 = on for HF, 1 = off)
                await this.com.setGpioOutput(5);
                await this.com.setGpioBit(5, input == 2 ? 0 : 1);
            }
        }
        else {
            // Standard R828D: Cable 1 LNA on (0x05 [6:5]=0b11) below 345 MHz, off (0b00) above
            let input = freq > 345000000 ? 0 : 1;
            if (this.input != input) {
                this.input = input;
                await this._writeRegMask(0x05, input == 0 ? 0x00 : 0x60, 0x60);
            }
        }
        return actual - upconvert;
    }
    getMinimumFrequency() {
        return this.isRtlSdrBlogV4 ? 0 : super.getMinimumFrequency();
    }
}
/**
 * RTL-SDR Blog v4 specific configurations for the multiplexer in different frequency bands. */
const MUX_CFGS_RTLSDRBLOGV4 = [
    [0, 0b0000, 0b00000010, 0b11011111],
    [2.2, 0b1000, 0b00000010, 0b11011111],
    [50, 0b1000, 0b00000010, 0b10111110],
    [55, 0b1000, 0b00000010, 0b10001011],
    [60, 0b1000, 0b00000010, 0b01111011],
    [65, 0b1000, 0b00000010, 0b01101001],
    [70, 0b1000, 0b00000010, 0b01011000],
    [75, 0b1000, 0b00000010, 0b01000100],
    [85, 0b0000, 0b00000010, 0b01000100],
    [90, 0b0000, 0b00000010, 0b00110100],
    [110, 0b0000, 0b00000010, 0b00100100],
    [112, 0b1000, 0b00000010, 0b00100100],
    [140, 0b1000, 0b00000010, 0b00010100],
    [172, 0b0000, 0b00000010, 0b00010100],
    [180, 0b0000, 0b00000010, 0b00010011],
    [242, 0b1000, 0b00000010, 0b00010011],
    [250, 0b1000, 0b00000010, 0b00010001],
    [280, 0b1000, 0b00000010, 0b00000000],
    [310, 0b1000, 0b01000001, 0b00000000],
    [588, 0b1000, 0b01000000, 0b00000000],
    //      ^       ^^    ^^    ^^^^^^^^
    //      |       ||    ||    ||||++++- LPF (0000: highest)
    //      |       ||    ||    ++++- LPNF (0000: highest)
    //      |       ||    ++- RF filter (00: high, 01: med, 10: low)
    //      |       ++- tracking filter (01: bypass)
    //      +- open drain (1: low Z)
];

// ---- rtlsdr/rtl2832u.js ----
// Copyright 2024 Jacobo Tarrio Barreiro. All rights reserved.
// Copyright 2013 Google Inc. All rights reserved.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.





/** Known RTL2832 devices. */
const TUNERS = [
    { vendorId: 0x0bda, productId: 0x2832 },
    { vendorId: 0x0bda, productId: 0x2838 },
];
/** Class that returns an open RTL2832U device. */
class RTL2832U_Provider {
    constructor(options) {
        this.webusb = options?.webusb || navigator.usb;
        this.device = undefined;
    }
    webusb;
    device;
    async get() {
        if (this.device === undefined) {
            this.device = await this.getDevice();
        }
        await this.device.open();
        return RTL2832U.open(this.device);
    }
    async getDevice() {
        if (this.webusb === undefined) {
            throw new RadioError(`This browser does not support the WebUSB API`, RadioErrorType.NoUsbSupport);
        }
        try {
            return this.webusb.requestDevice({ filters: TUNERS });
        }
        catch (e) {
            throw new RadioError(`No device was selected`, RadioErrorType.NoDeviceSelected, { cause: e });
        }
    }
}
/** Operations on the RTL2832U demodulator. */
class RTL2832U {
    com;
    tuner;
    /** Frequency of the oscillator crystal. */
    static XTAL_FREQ = 28800000;
    /** The number of bytes for each sample. */
    static BYTES_PER_SAMPLE = 2;
    constructor(com, tuner) {
        this.com = com;
        this.tuner = tuner;
        this.centerFrequency = 0;
        this.ppm = 0;
        this.gain = null;
        this.directSamplingMethod = DirectSampling.Off;
        this.directSampling = DirectSampling.Off;
        this.biasTeeEnabled = false;
        this.sampleRate = 0;
    }
    centerFrequency;
    ppm;
    gain;
    directSamplingMethod;
    directSampling;
    biasTeeEnabled;
    sampleRate;
    /**
     * Initializes the demodulator.
     * @param device The USB device.
     */
    static async open(device) {
        let com = new RtlCom(device);
        await com.claimInterface();
        await RTL2832U._init(com);
        let tuner = await RTL2832U._findTuner(com);
        let rtl = new RTL2832U(com, tuner);
        await rtl.setGain(rtl.gain);
        await rtl.setFrequencyCorrection(rtl.ppm);
        return rtl;
    }
    static async _init(com) {
        // USB_SYSCTL (0x2000): [0] DMA enable, [3] Full packet mode
        await com.setUsbReg(0x2000, 0b00001001, 1);
        // USB_EPA_MAXPKT (0x2158): Max packet size = 512 bytes (0x0200) for high-speed USB bulk transfers
        await com.setUsbReg(0x2158, 0x0200, 2);
        // USB_EPA_CTL (0x2148): [4] Stall endpoint, [9] FIFO reset (0x0210 in little-endian)
        await com.setUsbReg(0x2148, 0b0000001000010000, 2);
        // SYS_DEMOD_CTL1 (0x300b): Powers on demodulator analog circuitry and clock (0x22)
        await com.setSysReg(0x300b, 0b00100010);
        // SYS_DEMOD_CTL (0x3000): [7] Demod PLL enable, [6] ADC_I enable, [5] Release demod reset, [3] ADC_Q enable
        await com.setSysReg(0x3000, 0b11101000);
        // Demod Page 1, Reg 0x01: Soft reset demodulator (assert [2] soft_rst with 0x14, then deassert with 0x10)
        await com.setDemodReg(1, 0x01, 0b00010100, 1);
        await com.setDemodReg(1, 0x01, 0b00010000, 1);
        // Demod Page 1, Reg 0x15: [0] Spectrum inversion disabled, [1] Adjacent channel rejection disabled
        await com.setDemodReg(1, 0x15, 0b00000000, 1);
        // Demod Page 1, Regs 0x16-0x18: Carrier frequency offset [21:0] initialized to 0
        await com.setDemodReg(1, 0x16, 0x00, 1);
        await com.setDemodReg(1, 0x17, 0x00, 1);
        await com.setDemodReg(1, 0x18, 0x00, 1);
        // Demod Page 1, Regs 0x19-0x1b: Intermediate frequency (IF) registers [21:0] initialized to 0
        await com.setDemodReg(1, 0x19, 0x00, 1);
        await com.setDemodReg(1, 0x1a, 0x00, 1);
        await com.setDemodReg(1, 0x1b, 0x00, 1);
        // Demod Page 1, Regs 0x1c-0x2f: 16-tap decimation FIR filter coefficients (8 8-bit taps + 8 12-bit packed taps = 20 bytes)
        await com.setDemodReg(1, 0x1c, 0xca, 1);
        await com.setDemodReg(1, 0x1d, 0xdc, 1);
        await com.setDemodReg(1, 0x1e, 0xd7, 1);
        await com.setDemodReg(1, 0x1f, 0xd8, 1);
        await com.setDemodReg(1, 0x20, 0xe0, 1);
        await com.setDemodReg(1, 0x21, 0xf2, 1);
        await com.setDemodReg(1, 0x22, 0x0e, 1);
        await com.setDemodReg(1, 0x23, 0x35, 1);
        await com.setDemodReg(1, 0x24, 0x06, 1);
        await com.setDemodReg(1, 0x25, 0x50, 1);
        await com.setDemodReg(1, 0x26, 0x9c, 1);
        await com.setDemodReg(1, 0x27, 0x0d, 1);
        await com.setDemodReg(1, 0x28, 0x71, 1);
        await com.setDemodReg(1, 0x29, 0x11, 1);
        await com.setDemodReg(1, 0x2a, 0x14, 1);
        await com.setDemodReg(1, 0x2b, 0x71, 1);
        await com.setDemodReg(1, 0x2c, 0x74, 1);
        await com.setDemodReg(1, 0x2d, 0x19, 1);
        await com.setDemodReg(1, 0x2e, 0x41, 1);
        await com.setDemodReg(1, 0x2f, 0xa5, 1);
        // Demod Page 0, Reg 0x19: [2] Enable SDR mode, [5] Disable Digital AGC (DAGC)
        await com.setDemodReg(0, 0x19, 0b00000101, 1);
        // Demod Page 1, Regs 0x93-0x94: Initialize FSM (Finite State Machine) state-holding registers
        await com.setDemodReg(1, 0x93, 0b11110000, 1);
        await com.setDemodReg(1, 0x94, 0b00001111, 1);
        // Demod Page 1, Reg 0x11: [0] Disable DAGC
        await com.setDemodReg(1, 0x11, 0b00000000, 1);
        // Demod Page 1, Reg 0x04: [4:1] Disable RF/IF hardware AGC loop (loop gain set to 0)
        await com.setDemodReg(1, 0x04, 0b00000000, 1);
        // Demod Page 0, Reg 0x61: [5] Pass error packets, [6] Disable PID filter for raw SDR streaming
        await com.setDemodReg(0, 0x61, 0b01100000, 1);
        // Demod Page 0, Reg 0x06: [7] Fixed 1, [5:4] Default ADC_I/ADC_Q datapath (0b00)
        await com.setDemodReg(0, 0x06, 0b10000000, 1);
        // Demod Page 1, Reg 0xb1: [0] Enable Zero-IF baseband input (DVBT_EN_BBIN), [1] DC estimation, [3] IQ compensation, [4] IQ estimation
        await com.setDemodReg(1, 0xb1, 0b00011011, 1);
        // Demod Page 0, Reg 0x0d: Disable 4.096 MHz clock output on test point TP_CK0 to eliminate internal clock interference
        await com.setDemodReg(0, 0x0d, 0b10000011, 1);
    }
    /** Finds the tuner that's connected to this demodulator and returns the appropriate instance. */
    static async _findTuner(com) {
        let tuner = await R820T.maybeInit(com);
        if (tuner === null)
            tuner = await R828D.maybeInit(com);
        if (tuner === null) {
            await com.releaseInterface();
            throw new RadioError("Sorry, your USB dongle has an unsupported tuner chip.", RadioErrorType.UnsupportedDevice);
        }
        return tuner;
    }
    /**
     * Set the sample rate.
     * @param rate The sample rate, in samples/sec.
     * @returns a promise that resolves to the sample rate that was actually set.
     */
    async setSampleRate(rate) {
        this.sampleRate = rate;
        let ratio = Math.floor((this._getXtalFrequency() * (1 << 22)) / rate);
        ratio &= 0x0ffffffc;
        let realRate = Math.floor((this._getXtalFrequency() * (1 << 22)) / ratio);
        // Demod Page 1, Regs 0x9f & 0xa1: Resample ratio [27:2] (RSAMP_RATIO)
        // ratio = floor((xtal * 2^22) / rate) & 0x0ffffffc
        await this.com.setDemodReg(1, 0x9f, (ratio >> 16) & 0xffff, 2);
        await this.com.setDemodReg(1, 0xa1, ratio & 0xffff, 2);
        await this._resetDemodulator();
        return realRate;
    }
    async setFrequencyCorrection(ppm) {
        this.ppm = ppm;
        let ppmOffset = -1 * Math.floor((this.ppm * (1 << 24)) / 1000000);
        // Demod Page 1, Regs 0x3e [13:8] & 0x3f [7:0]: Sampling frequency offset
        await this.com.setDemodReg(1, 0x3e, (ppmOffset >> 8) & 0x3f, 1);
        await this.com.setDemodReg(1, 0x3f, ppmOffset & 0xff, 1);
        let xtalFrequency = this._getXtalFrequency();
        this.tuner.setXtalFrequency(xtalFrequency);
        let ifFreq = this.tuner.getIntermediateFrequency();
        if (ifFreq != 0) {
            await this._setIfFrequency(ifFreq);
        }
        if (this.centerFrequency != 0) {
            await this.setCenterFrequency(this.centerFrequency);
        }
        if (this.sampleRate != 0) {
            await this.setSampleRate(this.sampleRate);
        }
    }
    async _setIfFrequency(ifFreq) {
        let xtalFrequency = this._getXtalFrequency();
        let multiplier = -1 * Math.floor((ifFreq * (1 << 22)) / xtalFrequency);
        // Demod Page 1, Regs 0x19-0x1b: Digital down-converter intermediate frequency (IF) multiplier [21:0]
        await this.com.setDemodReg(1, 0x19, (multiplier >> 16) & 0x3f, 1);
        await this.com.setDemodReg(1, 0x1a, (multiplier >> 8) & 0xff, 1);
        await this.com.setDemodReg(1, 0x1b, multiplier & 0xff, 1);
        return Math.floor((-1 * multiplier * xtalFrequency) / (1 << 22));
    }
    getFrequencyCorrection() {
        return this.ppm;
    }
    async setGain(gain) {
        this.gain = gain;
        if (this.directSampling != DirectSampling.Off) {
            await this._enableRtlAgc(gain == null);
        }
        else {
            await this.com.openI2C();
            if (this.gain === null) {
                await this.tuner.setAutoGain();
            }
            else {
                await this.tuner.setManualGain(this.gain);
            }
            await this.com.closeI2C();
        }
    }
    getGain() {
        return this.gain;
    }
    async enableBiasTee(enabled) {
        this.biasTeeEnabled = enabled;
        await this.com.setGpioOutput(0);
        await this.com.setGpioBit(0, enabled ? 1 : 0);
    }
    isBiasTeeEnabled() {
        return this.biasTeeEnabled;
    }
    async _enableRtlAgc(enable) {
        // Demod Page 0, Reg 0x19: [2] SDR mode, [5] DAGC enable/disable (0x25 = DAGC enabled, 0x05 = DAGC disabled)
        await this.com.setDemodReg(0, 0x19, enable ? 0x25 : 0x05, 1);
    }
    _getXtalFrequency() {
        return Math.floor(RTL2832U.XTAL_FREQ * (1 + this.ppm / 1000000));
    }
    /** Resets the demodulator. */
    async _resetDemodulator() {
        // Demod Page 1, Reg 0x01: Toggle [2] soft_rst (0x14 asserts reset, 0x10 deasserts)
        await this.com.setDemodReg(1, 0x01, 0b00010100, 1);
        await this.com.setDemodReg(1, 0x01, 0b00010000, 1);
    }
    /**
     * Tunes the device to the given frequency.
     * @param freq The frequency to tune to, in Hertz.
     * @returns a promise that resolves to the actual tuned frequency.
     */
    async setCenterFrequency(freq) {
        await this._maybeSetDirectSampling(freq);
        let actualFreq;
        if (this.directSampling != DirectSampling.Off) {
            actualFreq = await this._setIfFrequency(freq);
        }
        else {
            await this.com.openI2C();
            actualFreq = await this.tuner.setFrequency(freq);
            await this.com.closeI2C();
        }
        this.centerFrequency = freq;
        return actualFreq;
    }
    /**
     * Sets the method used for direct sampling mode, or disables it.
     * If enabled, the radio will enter direct sampling mode for low frequencies.
     */
    async setDirectSamplingMethod(method) {
        if (this.directSamplingMethod == method)
            return;
        this.directSamplingMethod = method;
        if (this.centerFrequency != 0) {
            await this.setCenterFrequency(this.centerFrequency);
        }
    }
    /** Returns the current direct sampling method. */
    getDirectSamplingMethod() {
        return this.directSamplingMethod;
    }
    async _maybeSetDirectSampling(frequency) {
        let lowFrequency = frequency < this.tuner.getMinimumFrequency();
        let method = lowFrequency ? this.directSamplingMethod : DirectSampling.Off;
        if (this.directSampling == method)
            return;
        const tunerWasOn = this.directSampling == DirectSampling.Off;
        const useDirectSampling = method != DirectSampling.Off;
        this.directSampling = method;
        if (useDirectSampling) {
            if (tunerWasOn) {
                await this.tuner.close();
            }
            // Demod Page 1, Reg 0xb1: [0] Disable Zero-IF input (switches demodulator to low-IF direct sampling)
            await this.com.setDemodReg(1, 0xb1, 0b00011010, 1);
            // Demod Page 1, Reg 0x15: [0] Non-inverted spectrum
            await this.com.setDemodReg(1, 0x15, 0b00000000, 1);
            // Demod Page 0, Reg 0x06: [5:4] Select ADC datapath (0b00 for I-branch direct sampling, 0b01 to route Q ADC to I datapath)
            let regValue = method == DirectSampling.I ? 0b10000000 : 0b10010000;
            await this.com.setDemodReg(0, 0x06, regValue, 1);
            await this._enableRtlAgc(this.gain == null);
        }
        else {
            await this.tuner.open();
            let ifFreq = this.tuner.getIntermediateFrequency();
            if (ifFreq != 0) {
                await this._setIfFrequency(ifFreq);
            }
            // Demod Page 1, Reg 0x15: [0] Inverted spectrum (for tuner low-IF mixing)
            await this.com.setDemodReg(1, 0x15, 0b00000001, 1);
            // Demod Page 0, Reg 0x06: [5:4] Default ADC_I/ADC_Q datapath
            await this.com.setDemodReg(0, 0x06, 0b10000000, 1);
            await this._enableRtlAgc(false);
            await this.setGain(this.getGain());
        }
    }
    /** Resets the sample buffer. Call this before starting to read samples. */
    async resetBuffer() {
        // USB_EPA_CTL (0x2148): [4] Stall endpoint, [9] FIFO reset (0x0210 stalls and resets, 0x0000 clears stall)
        await this.com.setUsbReg(0x2148, 0b0000001000010000, 2);
        await this.com.setUsbReg(0x2148, 0x0000, 2);
    }
    /**
     * Reads a block of samples off the device.
     * @param length The number of samples to read.
     * @returns a promise that resolves to a SampleBlock.
     */
    async readSamples(length) {
        const data = await this.com.getSamples(length * RTL2832U.BYTES_PER_SAMPLE);
        const frequency = this.centerFrequency;
        const directSampling = this.directSampling != DirectSampling.Off;
        return { frequency, directSampling, data };
    }
    /** Stops the demodulator. */
    async close() {
        await this.tuner.close();
        await this.com.releaseInterface();
        await this.com.close();
    }
}

export { RTL2832U, RTL2832U_Provider, DirectSampling, R8xx, R820T, R828D, RtlCom, RadioError, RadioErrorType };
