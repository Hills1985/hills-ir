// HILLS v6.2.0 — True 4-Stage Intra-ALU Cut Pipeline PE (II=1, Critical-Path Balanced)
module ev_bms_traction_cbf_3out_stagecut_pe (
  input  wire               clk,
  input  wire               rst_n,
  input  wire               s_axis_tvalid,
  output wire               s_axis_tready,
  input  wire signed [31:0] adas_i8x4,
  input  wire signed [31:0] w_i8x4,
  input  wire signed [31:0] speed_q16,
  input  wire signed [31:0] dist_q16,
  input  wire signed [31:0] bms_regen_cap_q16,
  output wire               m_axis_tvalid,
  input  wire               m_axis_tready,
  output reg  signed [31:0] out0_o,
  output reg  signed [31:0] out1_o,
  output reg  signed [31:0] out2_o
);
  reg [3:0] vld_sr;
  reg signed [31:0] st1_adas_i8x4;
  reg signed [31:0] st2_adas_i8x4;
  reg signed [31:0] st3_adas_i8x4;
  reg signed [31:0] st1_w_i8x4;
  reg signed [31:0] st2_w_i8x4;
  reg signed [31:0] st3_w_i8x4;
  reg signed [31:0] st1_speed_q16;
  reg signed [31:0] st2_speed_q16;
  reg signed [31:0] st3_speed_q16;
  reg signed [31:0] st1_dist_q16;
  reg signed [31:0] st2_dist_q16;
  reg signed [31:0] st3_dist_q16;
  reg signed [31:0] st1_bms_regen_cap_q16;
  reg signed [31:0] st2_bms_regen_cap_q16;
  reg signed [31:0] st3_bms_regen_cap_q16;
  reg signed [31:0] st1_req_tq;
  reg signed [31:0] st2_req_tq;
  reg signed [31:0] st3_req_tq;
  reg signed [31:0] st1_regen_lim;
  reg signed [31:0] st2_regen_lim;
  reg signed [31:0] st3_regen_lim;
  reg signed [31:0] st1_v_pos;
  reg signed [31:0] st2_v_pos;
  reg signed [31:0] st3_v_pos;
  reg signed [31:0] st2_d_stop;
  reg signed [31:0] st3_d_stop;
  reg signed [31:0] st2_aeb_active;
  reg signed [31:0] st3_aeb_active;
  reg signed [31:0] st2_desired_tq;
  reg signed [31:0] st3_desired_tq;
  reg signed [31:0] st2_motor_tq;
  reg signed [31:0] st3_motor_tq;
  reg signed [31:0] st3_regen_shortfall;
  reg signed [31:0] st3_bms_derated;
  reg signed [31:0] st3_status_code;
  wire pipe_en = m_axis_tready || !vld_sr[3];
  assign s_axis_tready = pipe_en;
  assign m_axis_tvalid = vld_sr[3];
  wire [31:0] __d4a_0 = adas_i8x4, __d4b_0 = w_i8x4;
  wire signed [17:0] __d4s_0 = $signed(__d4a_0[7:0])*$signed(__d4b_0[7:0]) + $signed(__d4a_0[15:8])*$signed(__d4b_0[15:8]) + $signed(__d4a_0[23:16])*$signed(__d4b_0[23:16]) + $signed(__d4a_0[31:24])*$signed(__d4b_0[31:24]);
  wire signed [32:0] __d4t_0 = $signed(32'sd0) + $signed(__d4s_0);
  wire signed [31:0] __d4o_0 = (__d4t_0 > 33'sd2147483647) ? 32'sd2147483647 : ((__d4t_0 < -33'sd2147483648) ? -32'sd2147483648 : __d4t_0[31:0]);
  wire signed [31:0] __clp_1 = ($signed($signed(__d4o_0 <<< (32'sd6 & 32'd31))) < $signed(-32'sd327680)) ? -32'sd327680 : (($signed($signed(__d4o_0 <<< (32'sd6 & 32'd31))) > $signed(32'sd327680)) ? 32'sd327680 : $signed(__d4o_0 <<< (32'sd6 & 32'd31)));
  wire signed [31:0] __w_req_tq = __clp_1;
  wire signed [31:0] __clp_2 = ($signed(bms_regen_cap_q16) < $signed(32'sd0)) ? 32'sd0 : (($signed(bms_regen_cap_q16) > $signed(32'sd327680)) ? 32'sd327680 : bms_regen_cap_q16);
  wire signed [31:0] __w_regen_lim = __clp_2;
  wire signed [31:0] __clp_3 = ($signed(speed_q16) < $signed(32'sd0)) ? 32'sd0 : (($signed(speed_q16) > $signed(32'sd3276800)) ? 32'sd3276800 : speed_q16);
  wire signed [31:0] __w_v_pos = __clp_3;
  wire signed [63:0] __mrp_4 = $signed(st1_v_pos) * $signed(st1_v_pos);
  wire signed [47:0] __mrq_4 = __mrp_4[63:16];
  wire [15:0] __mrr_4 = __mrp_4[15:0];
  wire signed [48:0] __mri_4 = __mrq_4 + ((__mrr_4 > 16'd32768 || (__mrr_4 == 16'd32768 && __mrq_4[0])) ? 49'sd1 : 49'sd0);
  wire signed [31:0] __mro_4 = (__mri_4 > 49'sd2147483647) ? 32'sd2147483647 : ((__mri_4 < -49'sd2147483648) ? -32'sd2147483648 : __mri_4[31:0]);
  wire signed [32:0] __sa_5 = $signed($signed($signed(__mro_4) >>> (32'sd1 & 32'd31))) + $signed($signed($signed(st1_v_pos) >>> (32'sd1 & 32'd31)));
  wire signed [31:0] __sad_5 = (__sa_5 > 33'sd2147483647) ? 32'sd2147483647 : ((__sa_5 < -33'sd2147483648) ? -32'sd2147483648 : __sa_5[31:0]);
  wire signed [31:0] __w_d_stop = __sad_5;
  wire signed [31:0] __w_aeb_active = ($signed(st1_dist_q16) <= $signed(__w_d_stop) ? 32'sd1 : 32'sd0);
  wire signed [31:0] __sel_6 = (__w_aeb_active != 32'sd0) ? -32'sd327680 : st1_req_tq;
  wire signed [31:0] __w_desired_tq = __sel_6;
  wire signed [31:0] __clp_7 = ($signed(__w_desired_tq) < $signed($signed(32'sd0 - st1_regen_lim))) ? $signed(32'sd0 - st1_regen_lim) : (($signed(__w_desired_tq) > $signed(32'sd327680)) ? 32'sd327680 : __w_desired_tq);
  wire signed [31:0] __w_motor_tq = __clp_7;
  wire signed [32:0] __ss_8 = $signed(st2_motor_tq) - $signed(st2_desired_tq);
  wire signed [31:0] __ssb_8 = (__ss_8 > 33'sd2147483647) ? 32'sd2147483647 : ((__ss_8 < -33'sd2147483648) ? -32'sd2147483648 : __ss_8[31:0]);
  wire signed [31:0] __clp_9 = ($signed(__ssb_8) < $signed(32'sd0)) ? 32'sd0 : (($signed(__ssb_8) > $signed(32'sd327680)) ? 32'sd327680 : __ssb_8);
  wire signed [31:0] __w_regen_shortfall = __clp_9;
  wire signed [31:0] __w_bms_derated = ($signed(__w_regen_shortfall) > $signed(32'sd0) ? 32'sd1 : 32'sd0);
  wire signed [31:0] __sel_10 = (__w_bms_derated != 32'sd0) ? 32'sd1 : 32'sd0;
  wire signed [31:0] __sel_11 = (st2_aeb_active != 32'sd0) ? 32'sd2 : __sel_10;
  wire signed [31:0] __w_status_code = __sel_11;
  wire signed [31:0] __ret_w_0 = st3_motor_tq;
  wire signed [31:0] __ret_w_1 = st3_regen_shortfall;
  wire signed [31:0] __ret_w_2 = st3_status_code;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      vld_sr <= 4'b0;
      st1_adas_i8x4 <= 32'sd0;
      st2_adas_i8x4 <= 32'sd0;
      st3_adas_i8x4 <= 32'sd0;
      st1_w_i8x4 <= 32'sd0;
      st2_w_i8x4 <= 32'sd0;
      st3_w_i8x4 <= 32'sd0;
      st1_speed_q16 <= 32'sd0;
      st2_speed_q16 <= 32'sd0;
      st3_speed_q16 <= 32'sd0;
      st1_dist_q16 <= 32'sd0;
      st2_dist_q16 <= 32'sd0;
      st3_dist_q16 <= 32'sd0;
      st1_bms_regen_cap_q16 <= 32'sd0;
      st2_bms_regen_cap_q16 <= 32'sd0;
      st3_bms_regen_cap_q16 <= 32'sd0;
      st1_req_tq <= 32'sd0;
      st2_req_tq <= 32'sd0;
      st3_req_tq <= 32'sd0;
      st1_regen_lim <= 32'sd0;
      st2_regen_lim <= 32'sd0;
      st3_regen_lim <= 32'sd0;
      st1_v_pos <= 32'sd0;
      st2_v_pos <= 32'sd0;
      st3_v_pos <= 32'sd0;
      st2_d_stop <= 32'sd0;
      st3_d_stop <= 32'sd0;
      st2_aeb_active <= 32'sd0;
      st3_aeb_active <= 32'sd0;
      st2_desired_tq <= 32'sd0;
      st3_desired_tq <= 32'sd0;
      st2_motor_tq <= 32'sd0;
      st3_motor_tq <= 32'sd0;
      st3_regen_shortfall <= 32'sd0;
      st3_bms_derated <= 32'sd0;
      st3_status_code <= 32'sd0;
      out0_o <= 32'sd0;
      out1_o <= 32'sd0;
      out2_o <= 32'sd0;
    end else if (pipe_en) begin
      vld_sr <= {vld_sr[2:0], s_axis_tvalid};
      st1_adas_i8x4 <= adas_i8x4;
      st2_adas_i8x4 <= st1_adas_i8x4;
      st3_adas_i8x4 <= st2_adas_i8x4;
      st1_w_i8x4 <= w_i8x4;
      st2_w_i8x4 <= st1_w_i8x4;
      st3_w_i8x4 <= st2_w_i8x4;
      st1_speed_q16 <= speed_q16;
      st2_speed_q16 <= st1_speed_q16;
      st3_speed_q16 <= st2_speed_q16;
      st1_dist_q16 <= dist_q16;
      st2_dist_q16 <= st1_dist_q16;
      st3_dist_q16 <= st2_dist_q16;
      st1_bms_regen_cap_q16 <= bms_regen_cap_q16;
      st2_bms_regen_cap_q16 <= st1_bms_regen_cap_q16;
      st3_bms_regen_cap_q16 <= st2_bms_regen_cap_q16;
      st1_req_tq <= __w_req_tq;
      st2_req_tq <= st1_req_tq;
      st3_req_tq <= st2_req_tq;
      st1_regen_lim <= __w_regen_lim;
      st2_regen_lim <= st1_regen_lim;
      st3_regen_lim <= st2_regen_lim;
      st1_v_pos <= __w_v_pos;
      st2_v_pos <= st1_v_pos;
      st3_v_pos <= st2_v_pos;
      st2_d_stop <= __w_d_stop;
      st3_d_stop <= st2_d_stop;
      st2_aeb_active <= __w_aeb_active;
      st3_aeb_active <= st2_aeb_active;
      st2_desired_tq <= __w_desired_tq;
      st3_desired_tq <= st2_desired_tq;
      st2_motor_tq <= __w_motor_tq;
      st3_motor_tq <= st2_motor_tq;
      st3_regen_shortfall <= __w_regen_shortfall;
      st3_bms_derated <= __w_bms_derated;
      st3_status_code <= __w_status_code;
      out0_o <= __ret_w_0;
      out1_o <= __ret_w_1;
      out2_o <= __ret_w_2;
    end
  end
endmodule
