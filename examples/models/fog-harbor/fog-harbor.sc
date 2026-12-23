// 雾港回声。所有可保存的证据都是原文，进度从证据推导。
error MissingClue(instruction: string)
error StaticNoise
type RadioError = MissingClue | StaticNoise

data Discovery {
  Register(note: string)
  Echo(note: string)
  Revisit
}

data JournalEntry {
  Objective(title: string, text: string)
  Ending(title: string, text: string)
}

machine FogHarbor {
  context {
    dockClue: Option<string> = Option.None
    boatClue: Option<string> = Option.None
    message: Option<string> = Option.None
    chart: Option<string> = Option.None
    distress: Option<string> = Option.None
    feedback: string = "灯塔突然熄灭。雾里传来白鹭号的汽笛声，你得在它靠岸前找出安全航道。"
  }
  events {
    DOCK RADIO BOATHOUSE TOWER
    INSPECT TUNE(frequency: string)
    EAST WEST
  }
  output: JournalEntry

  ruleset progress strategy sum -> number {
    | ctx.dockClue is Option.Some(_) => 1
    | ctx.boatClue is Option.Some(_) => 1
    | ctx.message is Option.Some(_) => 1
    | ctx.chart is Option.Some(_) => 1
    | ctx.distress is Option.Some(_) => 1
  }
  ruleset objective -> JournalEntry {
    | ctx.dockClue is Option.None and ctx.boatClue is Option.None => JournalEntry.Objective("搜集识别码", "调查码头和船坞，先去哪一处都行。")
    | ctx.dockClue is Option.None => JournalEntry.Objective("核对浮标号", "码头的浮标上刻着一组数字。")
    | ctx.boatClue is Option.None => JournalEntry.Objective("查找呼号", "去船坞查一查白鹭号的呼号。")
    | ctx.message is Option.None => JournalEntry.Objective("接收电报", "去电报站，把浮标号和呼号依次连成四位频率。")
    | ctx.chart is Option.None => JournalEntry.Objective("查阅海图", "登上灯塔，查阅航道水深。")
    | ctx.distress is Option.None => JournalEntry.Objective("确认航向", "对照吃水与水深再发信号。那阵敲击声，船坞里还能听见吗？")
    | _ => JournalEntry.Objective("指引航向", "回灯塔发信号。航道水深必须大于白鹭号的吃水。")
  }
  ruleset towerOpen -> boolean {
    | ctx.message is Option.Some(_) => true
    | _ => false
  }
  ruleset canSignal -> boolean {
    | ctx.chart is Option.Some(_) => true
    | _ => false
  }

  // 即使猜中频率，也需核实两组识别码。已收到的电文不会被杂音覆盖。
  ruleset decode -> Option<string> failure RadioError {
    | ctx.message is Option.Some(_) => Result.Ok(Option.None)
    | ctx.dockClue is Option.None => Result.Err(MissingClue("先去码头核对浮标号。"))
    | ctx.boatClue is Option.None => Result.Err(MissingClue("先去船坞核对白鹭号的呼号。"))
    | event.frequency == "1742" => Result.Ok(Option.Some("白鹭号来电：吃水 5 米。已遥控开启塔门，另闻三短三长三短的敲击声。"))
    | _ => Result.Err(StaticNoise())
  }
  ruleset searchBoat -> Discovery {
    | ctx.boatClue is Option.None => Discovery.Register("修船簿：白鹭号，呼号 42。守塔人借走了领港艇，去取备用灯芯。")
    | ctx.message is Option.Some(_) and ctx.distress is Option.None => Discovery.Echo("回声来自西堤！领港艇失去动力，守塔人正敲击船壳求救。")
    | _ => Discovery.Revisit
  }

  initial Dock
  state Dock {
    on INSPECT -> LookAtBuoy
    on RADIO -> Radio assign { feedback = "收报机还亮着，旋钮停在两档之间。" }
    on BOATHOUSE -> Boathouse assign { feedback = "船坞空荡荡的，值班桌上摊着一本修船簿。" }
    on TOWER -> match towerOpen {
      | true => Tower assign { feedback = "塔门已开。主灯的灯芯烧断了，备用信号灯还能用。" }
      | false => Dock assign { feedback = "塔门锁着。先到电报站联络白鹭号。" }
    }
  }
  choice LookAtBuoy {
    match ctx.dockClue {
      | Option.None => Dock assign {
        dockClue = Option.Some("浮标号 17。背面的铜牌写着「浮标号在前，船只呼号在后」。"),
        feedback = "擦去浮标上的盐霜，你抄下了编号和调频顺序。"
      }
      | Option.Some(note) => Dock assign { feedback = note }
    }
  }

  state Boathouse {
    on DOCK -> Dock assign { feedback = "潮水拍打着码头边的旧浮标。" }
    on RADIO -> Radio assign { feedback = "收报机旁贴着一张调频说明。" }
    on TOWER -> match towerOpen {
      | true => Tower assign { feedback = "旋梯尽头，海图压在备用信号灯下。" }
      | false => Boathouse assign { feedback = "塔门锁着。先到电报站联络白鹭号。" }
    }
    on INSPECT -> Search
  }
  choice Search {
    match searchBoat {
      | Discovery.Register(note) => Boathouse assign { boatClue = Option.Some(note), feedback = note }
      | Discovery.Echo(note) => Boathouse assign { distress = Option.Some(note), feedback = note }
      | Discovery.Revisit => Listen
    }
  }
  choice Listen {
    match ctx.distress {
      | Option.Some(note) => Boathouse assign { feedback = note }
      | Option.None => Boathouse assign { feedback = "修船簿已经查过了。风里隐约有金属碰撞声。" }
    }
  }

  state Radio {
    on DOCK -> Dock assign { feedback = "潮水拍打着码头边的旧浮标。" }
    on BOATHOUSE -> Boathouse assign { feedback = "船坞里回声格外清晰。" }
    on TOWER -> match towerOpen {
      | true => Tower assign { feedback = "塔门应声开启。备用信号灯旁放着海图。" }
      | false => Radio assign { feedback = "塔门锁着。先接收白鹭号的电报。" }
    }
    on INSPECT assign { feedback = "调频说明：先输入两位浮标号，再输入两位船只呼号。" }
    on TUNE -> match decode {
      | Result.Err(MissingClue(text)) => Radio assign { feedback = text }
      | Result.Err(StaticNoise()) => Radio assign { feedback = "只有杂音。检查两组数字的先后顺序，再试一次。" }
      | Result.Ok(Option.Some(text)) => Radio assign { message = Option.Some(text), feedback = text }
      | Result.Ok(Option.None) => Radio assign { feedback = "电文已经抄录，塔门已开。" }
    }
  }

  state Tower {
    on DOCK -> Dock assign { feedback = "潮水拍打着码头边的旧浮标。" }
    on RADIO -> Radio assign { feedback = "收报机里传来白鹭号的呼叫。" }
    on BOATHOUSE -> Boathouse assign { feedback = "静下心来听，那阵敲击声又响了。" }
    on INSPECT -> ReadChart
    on EAST -> match canSignal {
      | true => Grounded
      | false => Tower assign { feedback = "先查阅海图，确认航道水深。" }
    }
    on WEST -> match canSignal {
      | true => Guide
      | false => Tower assign { feedback = "先查阅海图，确认航道水深。" }
    }
  }
  choice ReadChart {
    match ctx.chart {
      | Option.None => Tower assign {
        chart = Option.Some("低潮海图：东航道礁顶水深 3 米，西航道最浅处 7 米。"),
        feedback = "正值低潮。你把海图上的两处水深记在案卷里。"
      }
      | Option.Some(note) => Tower assign { feedback = note }
    }
  }
  choice Guide {
    match ctx.distress {
      | Option.None => Safe
      | Option.Some(_) => Reunion
    }
  }
  final Grounded output JournalEntry.Ending("暗礁搁浅", "东侧的灯光穿过浓雾。白鹭号吃水 5 米，船底撞上水下 3 米的暗礁，只能原地等待救援。")
  final Safe output JournalEntry.Ending("平安靠港", "白鹭号沿水深 7 米的西航道平安靠岸。汽笛停了，雾里却还响着微弱的敲击声。")
  final Reunion output JournalEntry.Ending("雾散人归", "白鹭号驶入西航道，照着你的信号在西堤救起守塔人。天亮前，灯塔和归船一起亮了起来。")
}
