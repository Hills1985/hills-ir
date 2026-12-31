// HILLS v6.2.0 — True 3-Stage Intra-ALU Cut Pipeline PE (II=1, Critical-Path Balanced)
module aero_pdg_glideslope_stagecut_pe (
  input  wire               clk,
  input  wire               rst_n,
  input  wire               s_axis_tvalid,
  output wire               s_axis_tready,
  input  wire signed [31:0] alt_q16,
  input  wire signed [31:0] vz_q16,
  input  wire signed [31:0] horiz_q16,
  input  wire signed [31:0] thrust_cmd_q16,
  output wire               m_axis_tvalid,
  input  wire               m_axis_tready,
  output reg  signed [31:0] out_o
);
  reg [2:0] vld_sr;
  reg signed [31:0] st1_alt_q16;
  reg signed [31:0] st2_alt_q16;
  reg signed [31:0] st1_vz_q16;
  reg signed [31:0] st2_vz_q16;
  reg signed [31:0] st1_horiz_q16;
  reg signed [31:0] st2_horiz_q16;
  reg signed [31:0] st1_thrust_cmd_q16;
  reg signed [31:0] st2_thrust_cmd_q16;
  reg signed [31:0] st1_h_abs;
  reg signed [31:0] st2_h_abs;
  reg signed [31:0] st2_alt_floor;
  reg signed [31:0] st1_v_down;
  reg signed [31:0] st2_v_down;
  reg signed [31:0] st2_brake_thrust;
  reg signed [31:0] st1_base_thrust;
  reg signed [31:0] st2_base_thrust;
  reg signed [31:0] st2_guided;
  reg signed [31:0] st2_cone_violated;
  wire pipe_en = m_axis_tready || !vld_sr[2];
  assign s_axis_tready = pipe_en;
  assign m_axis_tvalid = vld_sr[2];
  wire signed [31:0] __abs_0 = (horiz_q16 == -32'sd2147483648) ? 32'sd2147483647 : ((horiz_q16 < 32'sd0) ? -$signed(horiz_q16) : horiz_q16);
  wire signed [31:0] __clp_1 = ($signed(__abs_0) < $signed(32'sd0)) ? 32'sd0 : (($signed(__abs_0) > $signed(32'sd6553600)) ? 32'sd6553600 : __abs_0);
  wire signed [31:0] __w_h_abs = __clp_1;
  wire signed [63:0] __mrp_2 = $signed(st1_h_abs) * $signed(32'sd39322);
  wire signed [47:0] __mrq_2 = __mrp_2[63:16];
  wire [15:0] __mrr_2 = __mrp_2[15:0];
  wire signed [48:0] __mri_2 = __mrq_2 + ((__mrr_2 > 16'd32768 || (__mrr_2 == 16'd32768 && __mrq_2[0])) ? 49'sd1 : 49'sd0);
  wire signed [31:0] __mro_2 = (__mri_2 > 49'sd2147483647) ? 32'sd2147483647 : ((__mri_2 < -49'sd2147483648) ? -32'sd2147483648 : __mri_2[31:0]);
  wire signed [31:0] __w_alt_floor = __mro_2;
  wire signed [31:0] __clp_3 = ($signed($signed(32'sd0 - vz_q16)) < $signed(32'sd0)) ? 32'sd0 : (($signed($signed(32'sd0 - vz_q16)) > $signed(32'sd1966080)) ? 32'sd1966080 : $signed(32'sd0 - vz_q16));
  wire signed [31:0] __w_v_down = __clp_3;
  wire signed [63:0] __mrp_4 = $signed(st1_v_down) * $signed(st1_v_down);
  wire signed [47:0] __mrq_4 = __mrp_4[63:16];
  wire [15:0] __mrr_4 = __mrp_4[15:0];
  wire signed [48:0] __mri_4 = __mrq_4 + ((__mrr_4 > 16'd32768 || (__mrr_4 == 16'd32768 && __mrq_4[0])) ? 49'sd1 : 49'sd0);
  wire signed [31:0] __mro_4 = (__mri_4 > 49'sd2147483647) ? 32'sd2147483647 : ((__mri_4 < -49'sd2147483648) ? -32'sd2147483648 : __mri_4[31:0]);
  wire signed [32:0] __sa_5 = $signed(32'sd65536) + $signed($signed($signed(__mro_4) >>> (32'sd2 & 32'd31)));
  wire signed [31:0] __sad_5 = (__sa_5 > 33'sd2147483647) ? 32'sd2147483647 : ((__sa_5 < -33'sd2147483648) ? -32'sd2147483648 : __sa_5[31:0]);
  wire signed [31:0] __w_brake_thrust = __sad_5;
  wire signed [31:0] __clp_6 = ($signed(thrust_cmd_q16) < $signed(32'sd32768)) ? 32'sd32768 : (($signed(thrust_cmd_q16) > $signed(32'sd327680)) ? 32'sd327680 : thrust_cmd_q16);
  wire signed [31:0] __w_base_thrust = __clp_6;
  wire signed [31:0] __clp_7 = ($signed(__w_brake_thrust) < $signed(32'sd32768)) ? 32'sd32768 : (($signed(__w_brake_thrust) > $signed(32'sd327680)) ? 32'sd327680 : __w_brake_thrust);
  wire signed [31:0] __sel_8 = (($signed(__w_brake_thrust) > $signed(st1_base_thrust) ? 32'sd1 : 32'sd0) != 32'sd0) ? __clp_7 : st1_base_thrust;
  wire signed [31:0] __w_guided = __sel_8;
  wire signed [31:0] __clp_9 = ($signed(st1_alt_q16) < $signed(32'sd0)) ? 32'sd0 : (($signed(st1_alt_q16) > $signed(32'sd13107200)) ? 32'sd13107200 : st1_alt_q16);
  wire signed [31:0] __w_cone_violated = ($signed(__clp_9) < $signed(__w_alt_floor) ? 32'sd1 : 32'sd0);
  wire signed [31:0] __sel_10 = (st2_cone_violated != 32'sd0) ? 32'sd327680 : st2_guided;
  wire signed [31:0] __ret_w_0 = __sel_10;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      vld_sr <= 3'b0;
      st1_alt_q16 <= 32'sd0;
      st2_alt_q16 <= 32'sd0;
      st1_vz_q16 <= 32'sd0;
      st2_vz_q16 <= 32'sd0;
      st1_horiz_q16 <= 32'sd0;
      st2_horiz_q16 <= 32'sd0;
      st1_thrust_cmd_q16 <= 32'sd0;
      st2_thrust_cmd_q16 <= 32'sd0;
      st1_h_abs <= 32'sd0;
      st2_h_abs <= 32'sd0;
      st2_alt_floor <= 32'sd0;
      st1_v_down <= 32'sd0;
      st2_v_down <= 32'sd0;
      st2_brake_thrust <= 32'sd0;
      st1_base_thrust <= 32'sd0;
      st2_base_thrust <= 32'sd0;
      st2_guided <= 32'sd0;
      st2_cone_violated <= 32'sd0;
      out_o <= 32'sd0;
    end else if (pipe_en) begin
      vld_sr <= {vld_sr[1:0], s_axis_tvalid};
      st1_alt_q16 <= alt_q16;
      st2_alt_q16 <= st1_alt_q16;
      st1_vz_q16 <= vz_q16;
      st2_vz_q16 <= st1_vz_q16;
      st1_horiz_q16 <= horiz_q16;
      st2_horiz_q16 <= st1_horiz_q16;
      st1_thrust_cmd_q16 <= thrust_cmd_q16;
      st2_thrust_cmd_q16 <= st1_thrust_cmd_q16;
      st1_h_abs <= __w_h_abs;
      st2_h_abs <= st1_h_abs;
      st2_alt_floor <= __w_alt_floor;
      st1_v_down <= __w_v_down;
      st2_v_down <= st1_v_down;
      st2_brake_thrust <= __w_brake_thrust;
      st1_base_thrust <= __w_base_thrust;
      st2_base_thrust <= st1_base_thrust;
      st2_guided <= __w_guided;
      st2_cone_violated <= __w_cone_violated;
      out_o <= __ret_w_0;
    end
  end
endmodule
