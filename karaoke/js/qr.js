// Gerador de QR Code 100% client-side (zero dependências externas)
// Baseado no algoritmo padrão ISO/IEC 18004 (qrcode-generator, MIT License)
(function (global) {
  'use strict';

  var qrcode = function (typeNumber, errorCorrectionLevel) {
    var PAD0 = 0xec;
    var PAD1 = 0x11;
    var _typeNumber = typeNumber;
    var _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
    var _modules = null;
    var _moduleCount = 0;
    var _dataCache = null;
    var _dataList = [];
    var _this = {};

    var makeImpl = function (test, maskPattern) {
      _moduleCount = _typeNumber * 4 + 17;
      _modules = (function (moduleCount) {
        var modules = new Array(moduleCount);
        for (var row = 0; row < moduleCount; row += 1) {
          modules[row] = new Array(moduleCount);
          for (var col = 0; col < moduleCount; col += 1) {
            modules[row][col] = null;
          }
        }
        return modules;
      })(_moduleCount);

      setupPositionProbePattern(0, 0);
      setupPositionProbePattern(_moduleCount - 7, 0);
      setupPositionProbePattern(0, _moduleCount - 7);
      setupPositionAdjustPattern();
      setupTimingPattern();
      setupTypeInfo(test, maskPattern);
      if (_typeNumber >= 7) setupTypeNumber(test);
      if (_dataCache == null) {
        _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
      }
      mapData(_dataCache, maskPattern);
    };

    var setupPositionProbePattern = function (row, col) {
      for (var r = -1; r <= 7; r += 1) {
        if (row + r <= -1 || _moduleCount <= row + r) continue;
        for (var c = -1; c <= 7; c += 1) {
          if (col + c <= -1 || _moduleCount <= col + c) continue;
          if (
            (0 <= r && r <= 6 && (c === 0 || c === 6)) ||
            (0 <= c && c <= 6 && (r === 0 || r === 6)) ||
            (2 <= r && r <= 4 && 2 <= c && c <= 4)
          ) {
            _modules[row + r][col + c] = true;
          } else {
            _modules[row + r][col + c] = false;
          }
        }
      }
    };

    var getBestMaskPattern = function () {
      var minLostPoint = 0;
      var pattern = 0;
      for (var i = 0; i < 8; i += 1) {
        makeImpl(true, i);
        var lostPoint = QRUtil.getLostPoint(_this);
        if (i === 0 || minLostPoint > lostPoint) {
          minLostPoint = lostPoint;
          pattern = i;
        }
      }
      return pattern;
    };

    var setupTimingPattern = function () {
      for (var r = 8; r < _moduleCount - 8; r += 1) {
        if (_modules[r][6] != null) continue;
        _modules[r][6] = r % 2 === 0;
      }
      for (var c = 8; c < _moduleCount - 8; c += 1) {
        if (_modules[6][c] != null) continue;
        _modules[6][c] = c % 2 === 0;
      }
    };

    var setupPositionAdjustPattern = function () {
      var pos = QRUtil.getPatternPosition(_typeNumber);
      for (var i = 0; i < pos.length; i += 1) {
        for (var j = 0; j < pos.length; j += 1) {
          var row = pos[i];
          var col = pos[j];
          if (_modules[row][col] != null) continue;
          for (var r = -2; r <= 2; r += 1) {
            for (var c = -2; c <= 2; c += 1) {
              _modules[row + r][col + c] =
                r === -2 || r === 2 || c === -2 || c === 2 || (r === 0 && c === 0);
            }
          }
        }
      }
    };

    var setupTypeNumber = function (test) {
      var bits = QRUtil.getBCHTypeNumber(_typeNumber);
      for (var i = 0; i < 18; i += 1) {
        var mod = !test && ((bits >> i) & 1) === 1;
        _modules[Math.floor(i / 3)][(i % 3) + _moduleCount - 8 - 3] = mod;
      }
      for (var j = 0; j < 18; j += 1) {
        var mod2 = !test && ((bits >> j) & 1) === 1;
        _modules[(j % 3) + _moduleCount - 8 - 3][Math.floor(j / 3)] = mod2;
      }
    };

    var setupTypeInfo = function (test, maskPattern) {
      var data = (_errorCorrectionLevel << 3) | maskPattern;
      var bits = QRUtil.getBCHTypeInfo(data);
      for (var i = 0; i < 15; i += 1) {
        var mod = !test && ((bits >> i) & 1) === 1;
        if (i < 6) _modules[i][8] = mod;
        else if (i < 8) _modules[i + 1][8] = mod;
        else _modules[_moduleCount - 15 + i][8] = mod;
      }
      for (var j = 0; j < 15; j += 1) {
        var mod2 = !test && ((bits >> j) & 1) === 1;
        if (j < 8) _modules[8][_moduleCount - j - 1] = mod2;
        else if (j < 9) _modules[8][15 - j - 1 + 1] = mod2;
        else _modules[8][15 - j - 1] = mod2;
      }
      _modules[_moduleCount - 8][8] = !test;
    };

    var mapData = function (data, maskPattern) {
      var inc = -1;
      var row = _moduleCount - 1;
      var bitIndex = 7;
      var byteIndex = 0;
      var maskFunc = QRUtil.getMaskFunction(maskPattern);
      for (var col = _moduleCount - 1; col > 0; col -= 2) {
        if (col === 6) col -= 1;
        while (true) {
          for (var c = 0; c < 2; c += 1) {
            if (_modules[row][col - c] == null) {
              var dark = false;
              if (byteIndex < data.length) {
                dark = ((data[byteIndex] >>> bitIndex) & 1) === 1;
              }
              if (maskFunc(row, col - c)) dark = !dark;
              _modules[row][col - c] = dark;
              bitIndex -= 1;
              if (bitIndex === -1) {
                byteIndex += 1;
                bitIndex = 7;
              }
            }
          }
          row += inc;
          if (row < 0 || _moduleCount <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }
    };

    var createBytes = function (buffer, rsBlocks) {
      var offset = 0;
      var maxDcCount = 0;
      var maxEcCount = 0;
      var dcdata = new Array(rsBlocks.length);
      var ecdata = new Array(rsBlocks.length);
      for (var r = 0; r < rsBlocks.length; r += 1) {
        var dcCount = rsBlocks[r].dataCount;
        var ecCount = rsBlocks[r].totalCount - dcCount;
        maxDcCount = Math.max(maxDcCount, dcCount);
        maxEcCount = Math.max(maxEcCount, ecCount);
        dcdata[r] = new Array(dcCount);
        for (var i = 0; i < dcdata[r].length; i += 1) {
          dcdata[r][i] = 0xff & buffer.getBuffer()[i + offset];
        }
        offset += dcCount;
        var rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
        var rawPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1);
        var modPoly = rawPoly.mod(rsPoly);
        ecdata[r] = new Array(rsPoly.getLength() - 1);
        for (var j = 0; j < ecdata[r].length; j += 1) {
          var modIndex = j + modPoly.getLength() - ecdata[r].length;
          ecdata[r][j] = modIndex >= 0 ? modPoly.getAt(modIndex) : 0;
        }
      }
      var totalCodeCount = 0;
      for (var k = 0; k < rsBlocks.length; k += 1) totalCodeCount += rsBlocks[k].totalCount;
      var data = new Array(totalCodeCount);
      var index = 0;
      for (var m = 0; m < maxDcCount; m += 1) {
        for (var r2 = 0; r2 < rsBlocks.length; r2 += 1) {
          if (m < dcdata[r2].length) data[index++] = dcdata[r2][m];
        }
      }
      for (var n = 0; n < maxEcCount; n += 1) {
        for (var r3 = 0; r3 < rsBlocks.length; r3 += 1) {
          if (n < ecdata[r3].length) data[index++] = ecdata[r3][n];
        }
      }
      return data;
    };

    var createData = function (typeNumber2, errorCorrectionLevel2, dataList) {
      var rsBlocks = QRRSBlock.getRSBlocks(typeNumber2, errorCorrectionLevel2);
      var buffer = qrBitBuffer();
      for (var i = 0; i < dataList.length; i += 1) {
        var data = dataList[i];
        buffer.put(data.getMode(), 4);
        buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber2));
        data.write(buffer);
      }
      var totalDataCount = 0;
      for (var j = 0; j < rsBlocks.length; j += 1) totalDataCount += rsBlocks[j].dataCount;
      if (buffer.getLengthInBits() > totalDataCount * 8) {
        throw new Error('QR code overflow');
      }
      if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) buffer.put(0, 4);
      while (buffer.getLengthInBits() % 8 !== 0) buffer.putBit(false);
      while (true) {
        if (buffer.getLengthInBits() >= totalDataCount * 8) break;
        buffer.put(PAD0, 8);
        if (buffer.getLengthInBits() >= totalDataCount * 8) break;
        buffer.put(PAD1, 8);
      }
      return createBytes(buffer, rsBlocks);
    };

    _this.addData = function (data) {
      _dataList.push(qr8BitByte(data));
      _dataCache = null;
    };
    _this.isDark = function (row, col) {
      return _modules[row][col];
    };
    _this.getModuleCount = function () {
      return _moduleCount;
    };
    _this.make = function () {
      if (_typeNumber < 1) {
        var t;
        for (t = 1; t < 20; t += 1) {
          var rsBlocks = QRRSBlock.getRSBlocks(t, _errorCorrectionLevel);
          var buffer = qrBitBuffer();
          for (var i = 0; i < _dataList.length; i += 1) {
            var data = _dataList[i];
            buffer.put(data.getMode(), 4);
            buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), t));
            data.write(buffer);
          }
          var totalDataCount = 0;
          for (var j = 0; j < rsBlocks.length; j += 1) totalDataCount += rsBlocks[j].dataCount;
          if (buffer.getLengthInBits() <= totalDataCount * 8) break;
        }
        _typeNumber = t;
      }
      makeImpl(false, getBestMaskPattern());
    };
    _this.createSvgTag = function (cellSize, margin) {
      cellSize = cellSize || 4;
      margin = typeof margin === 'undefined' ? cellSize * 2 : margin;
      var count = _this.getModuleCount();
      var size = count * cellSize + margin * 2;
      var d = '';
      var rect = 'l' + cellSize + ',0 0,' + cellSize + ' -' + cellSize + ',0 0,-' + cellSize + 'z ';
      for (var r = 0; r < count; r += 1) {
        var y = r * cellSize + margin;
        for (var c = 0; c < count; c += 1) {
          if (_this.isDark(r, c)) {
            d += 'M' + (c * cellSize + margin) + ',' + y + rect;
          }
        }
      }
      return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size +
        '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#f1e7d2"/>' +
        '<path d="' + d + '" fill="#16120f"/></svg>'
      );
    };
    return _this;
  };

  var QRMode = { MODE_8BIT_BYTE: 1 << 2 };
  var QRErrorCorrectionLevel = { L: 1, M: 0, Q: 3, H: 2 };
  var QRMaskPattern = {
    PATTERN000: 0, PATTERN001: 1, PATTERN010: 2, PATTERN011: 3,
    PATTERN100: 4, PATTERN101: 5, PATTERN110: 6, PATTERN111: 7,
  };

  var QRUtil = (function () {
    var PATTERN_POSITION_TABLE = [
      [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42],
      [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62],
      [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78],
      [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90],
    ];
    var G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | 1;
    var G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | 1;
    var G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

    var getBCHDigit = function (data) {
      var digit = 0;
      while (data !== 0) { digit += 1; data >>>= 1; }
      return digit;
    };

    return {
      getBCHTypeInfo: function (data) {
        var d = data << 10;
        while (getBCHDigit(d) - getBCHDigit(G15) >= 0) d ^= G15 << (getBCHDigit(d) - getBCHDigit(G15));
        return ((data << 10) | d) ^ G15_MASK;
      },
      getBCHTypeNumber: function (data) {
        var d = data << 12;
        while (getBCHDigit(d) - getBCHDigit(G18) >= 0) d ^= G18 << (getBCHDigit(d) - getBCHDigit(G18));
        return (data << 12) | d;
      },
      getPatternPosition: function (typeNumber) {
        return PATTERN_POSITION_TABLE[typeNumber - 1];
      },
      getMaskFunction: function (maskPattern) {
        switch (maskPattern) {
          case QRMaskPattern.PATTERN000: return function (i, j) { return (i + j) % 2 === 0; };
          case QRMaskPattern.PATTERN001: return function (i) { return i % 2 === 0; };
          case QRMaskPattern.PATTERN010: return function (i, j) { return j % 3 === 0; };
          case QRMaskPattern.PATTERN011: return function (i, j) { return (i + j) % 3 === 0; };
          case QRMaskPattern.PATTERN100: return function (i, j) { return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0; };
          case QRMaskPattern.PATTERN101: return function (i, j) { return ((i * j) % 2) + ((i * j) % 3) === 0; };
          case QRMaskPattern.PATTERN110: return function (i, j) { return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0; };
          case QRMaskPattern.PATTERN111: return function (i, j) { return (((i * j) % 3) + ((i + j) % 2)) % 2 === 0; };
          default: throw new Error('bad maskPattern');
        }
      },
      getErrorCorrectPolynomial: function (ecLen) {
        var a = qrPolynomial([1], 0);
        for (var i = 0; i < ecLen; i += 1) a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0));
        return a;
      },
      getLengthInBits: function (mode, type) {
        if (type < 10) return 8;
        return 16;
      },
      getLostPoint: function (qr) {
        var count = qr.getModuleCount();
        var lost = 0;
        var darkCount = 0;
        for (var r = 0; r < count; r += 1) {
          for (var c = 0; c < count; c += 1) {
            var same = 0;
            var dark = qr.isDark(r, c);
            if (dark) darkCount += 1;
            for (var dr = -1; dr <= 1; dr += 1) {
              if (r + dr < 0 || count <= r + dr) continue;
              for (var dc = -1; dc <= 1; dc += 1) {
                if (c + dc < 0 || count <= c + dc || (dr === 0 && dc === 0)) continue;
                if (dark === qr.isDark(r + dr, c + dc)) same += 1;
              }
            }
            if (same > 5) lost += 3 + same - 5;
          }
        }
        var ratio = Math.abs((100 * darkCount) / count / count - 50) / 5;
        return lost + ratio * 10;
      },
    };
  })();

  var QRMath = (function () {
    var EXP_TABLE = new Array(256);
    var LOG_TABLE = new Array(256);
    for (var i = 0; i < 8; i += 1) EXP_TABLE[i] = 1 << i;
    for (var j = 8; j < 256; j += 1) {
      EXP_TABLE[j] = EXP_TABLE[j - 4] ^ EXP_TABLE[j - 5] ^ EXP_TABLE[j - 6] ^ EXP_TABLE[j - 8];
    }
    for (var k = 0; k < 255; k += 1) LOG_TABLE[EXP_TABLE[k]] = k;
    return {
      glog: function (n) { return LOG_TABLE[n]; },
      gexp: function (n) {
        while (n < 0) n += 255;
        while (n >= 256) n -= 255;
        return EXP_TABLE[n];
      },
    };
  })();

  function qrPolynomial(num, shift) {
    var offset = 0;
    while (offset < num.length && num[offset] === 0) offset += 1;
    var _num = new Array(num.length - offset + shift);
    for (var i = 0; i < num.length - offset; i += 1) _num[i] = num[i + offset];
    return {
      getAt: function (idx) { return _num[idx]; },
      getLength: function () { return _num.length; },
      multiply: function (e) {
        var res = new Array(_num.length + e.getLength() - 1);
        for (var a = 0; a < _num.length; a += 1) {
          for (var b = 0; b < e.getLength(); b += 1) {
            res[a + b] ^= QRMath.gexp(QRMath.glog(_num[a]) + QRMath.glog(e.getAt(b)));
          }
        }
        return qrPolynomial(res, 0);
      },
      mod: function (e) {
        if (_num.length - e.getLength() < 0) return this;
        var ratio = QRMath.glog(_num[0]) - QRMath.glog(e.getAt(0));
        var res = _num.slice();
        for (var a = 0; a < e.getLength(); a += 1) {
          res[a] ^= QRMath.gexp(QRMath.glog(e.getAt(a)) + ratio);
        }
        return qrPolynomial(res, 0).mod(e);
      },
    };
  }

  var QRRSBlock = (function () {
    var TABLE = [
      [1, 26, 19], [1, 26, 16], [1, 26, 13], [1, 26, 9],
      [1, 44, 34], [1, 44, 28], [1, 44, 22], [1, 44, 16],
      [1, 70, 55], [1, 70, 44], [2, 35, 17], [2, 35, 13],
      [1, 100, 80], [2, 50, 32], [2, 50, 24], [4, 25, 9],
      [1, 134, 108], [2, 67, 43], [2, 33, 15, 2, 34, 16], [2, 33, 11, 2, 34, 12],
      [2, 86, 68], [4, 43, 27], [4, 43, 19], [4, 43, 15],
      [2, 98, 78], [4, 49, 31], [2, 32, 14, 4, 33, 15], [4, 39, 13, 1, 40, 14],
      [2, 121, 97], [2, 60, 38, 2, 61, 39], [4, 40, 18, 2, 41, 19], [4, 40, 14, 2, 41, 15],
      [2, 146, 116], [3, 58, 36, 2, 59, 37], [4, 36, 16, 4, 37, 17], [4, 36, 12, 4, 37, 13],
      [2, 86, 68, 2, 87, 69], [4, 69, 43, 1, 70, 44], [6, 43, 19, 2, 44, 20], [6, 43, 15, 2, 44, 16],
      [4, 101, 81], [1, 80, 50, 4, 81, 51], [4, 50, 22, 4, 51, 23], [3, 36, 12, 8, 37, 13],
      [2, 116, 92, 2, 117, 93], [6, 58, 36, 2, 59, 37], [4, 46, 20, 6, 47, 21], [7, 42, 14, 4, 43, 15],
      [4, 133, 107], [8, 59, 37, 1, 60, 38], [8, 44, 20, 4, 45, 21], [12, 33, 11, 4, 34, 12],
      [3, 145, 115, 1, 146, 116], [4, 64, 40, 5, 65, 41], [11, 36, 16, 5, 37, 17], [11, 36, 12, 5, 37, 13],
      [5, 109, 87, 1, 110, 88], [5, 65, 41, 5, 66, 42], [5, 54, 24, 7, 55, 25], [11, 36, 12, 7, 37, 13],
      [5, 122, 98, 1, 123, 99], [7, 73, 45, 3, 74, 46], [15, 43, 19, 2, 44, 20], [3, 45, 15, 13, 46, 16],
      [1, 135, 107, 5, 136, 108], [10, 74, 46, 1, 75, 47], [1, 50, 22, 15, 51, 23], [2, 42, 14, 17, 43, 15],
      [5, 150, 120, 1, 151, 121], [9, 69, 43, 4, 70, 44], [17, 50, 22, 1, 51, 23], [2, 42, 14, 19, 43, 15],
      [3, 141, 113, 4, 142, 114], [3, 70, 44, 11, 71, 45], [17, 47, 21, 4, 48, 22], [9, 39, 13, 16, 40, 14],
    ];
    return {
      getRSBlocks: function (typeNumber, ecLevel) {
        var idx = ecLevel === QRErrorCorrectionLevel.L ? 0 : ecLevel === QRErrorCorrectionLevel.M ? 1 : ecLevel === QRErrorCorrectionLevel.Q ? 2 : 3;
        var rsBlock = TABLE[(typeNumber - 1) * 4 + idx];
        var list = [];
        for (var i = 0; i < rsBlock.length / 3; i += 1) {
          var count = rsBlock[i * 3];
          var totalCount = rsBlock[i * 3 + 1];
          var dataCount = rsBlock[i * 3 + 2];
          for (var j = 0; j < count; j += 1) list.push({ totalCount: totalCount, dataCount: dataCount });
        }
        return list;
      },
    };
  })();

  function qrBitBuffer() {
    var _buffer = [];
    var _length = 0;
    return {
      getBuffer: function () { return _buffer; },
      getLengthInBits: function () { return _length; },
      put: function (num, length) {
        for (var i = 0; i < length; i += 1) this.putBit(((num >>> (length - i - 1)) & 1) === 1);
      },
      putBit: function (bit) {
        var idx = Math.floor(_length / 8);
        if (_buffer.length <= idx) _buffer.push(0);
        if (bit) _buffer[idx] |= 0x80 >>> (_length % 8);
        _length += 1;
      },
    };
  }

  function qr8BitByte(data) {
    var bytes = [];
    for (var i = 0; i < data.length; i += 1) {
      var code = data.charCodeAt(i);
      if (code < 0x80) bytes.push(code);
      else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      else bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
    return {
      getMode: function () { return QRMode.MODE_8BIT_BYTE; },
      getLength: function () { return bytes.length; },
      write: function (buffer) {
        for (var j = 0; j < bytes.length; j += 1) buffer.put(bytes[j], 8);
      },
    };
  }

  var _qrCache = {};
  global.WilQR = {
    svg: function (texto) {
      if (!texto) return '';
      var key = String(texto);
      if (_qrCache[key]) return _qrCache[key];
      var qr = qrcode(0, 'M');
      qr.addData(key);
      qr.make();
      var svg = qr.createSvgTag(6, 12);
      _qrCache[key] = svg;
      return svg;
    },
  };
})(window);
