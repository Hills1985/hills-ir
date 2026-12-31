// HILLS v6.2.0 — True 3-Stage Intra-ALU Cut Pipeline PE (II=1, Critical-Path Balanced)
module hills_grade_1000_stagecut_pe (
  input  wire               clk,
  input  wire               rst_n,
  input  wire               s_axis_tvalid,
  output wire               s_axis_tready,
  input  wire signed [31:0] hard_fails,
  input  wire signed [31:0] deduct_i8x4,
  input  wire signed [31:0] weights_i8x4,
  input  wire signed [31:0] scale_q16,
  output wire               m_axis_tvalid,
  input  wire               m_axis_tready,
  output reg  signed [31:0] out_o
);
  reg [2:0] vld_sr;
  reg signed [31:0] st1_hard_fails;
  reg signed [31:0] st2_hard_fails;
  reg signed [31:0] st1_deduct_i8x4;
  reg signed [31:0] st2_deduct_i8x4;
  reg signed [31:0] st1_weights_i8x4;
  reg signed [31:0] st2_weights_i8x4;
  reg signed [31:0] st1_scale_q16;
  reg signed [31:0] st2_scale_q16;
  reg signed [31:0] st1_weighted_raw;
  reg signed [31:0] st2_weighted_raw;
  reg signed [31:0] st1_pos_pen;
  reg signed [31:0] st2_pos_pen;
  reg signed [31:0] st2_scaled_q16;
  reg signed [31:0] st2_total_deduct;
  reg signed [31:0] st2_base_score;
  wire pipe_en = m_axis_tready || !vld_sr[2];
  assign s_axis_tready = pipe_en;
  assign m_axis_tvalid = vld_sr[2];
  wire [31:0] __d4a_0 = deduct_i8x4, __d4b_0 = weights_i8x4;
  wire signed [17:0] __d4s_0 = $signed(__d4a_0[7:0])*$signed(__d4b_0[7:0]) + $signed(__d4a_0[15:8])*$signed(__d4b_0[15:8]) + $signed(__d4a_0[23:16])*$signed(__d4b_0[23:16]) + $signed(__d4a_0[31:24])*$signed(__d4b_0[31:24]);
  wire signed [32:0] __d4t_0 = $signed(32'sd0) + $signed(__d4s_0);
  wire signed [31:0] __d4o_0 = (__d4t_0 > 33'sd2147483647) ? 32'sd2147483647 : ((__d4t_0 < -33'sd2147483648) ? -32'sd2147483648 : __d4t_0[31:0]);
  wire signed [31:0] __w_weighted_raw = __d4o_0;
  wire signed [31:0] __clp_1 = ($signed(__w_weighted_raw) < $signed(32'sd0)) ? 32'sd0 : (($signed(__w_weighted_raw) > $signed(32'sd32767)) ? 32'sd32767 : __w_weighted_raw);
  wire signed [31:0] __w_pos_pen = __clp_1;
  wire signed [31:0] __clp_2 = ($signed(st1_scale_q16) < $signed(32'sd0)) ? 32'sd0 : (($signed(st1_scale_q16) > $signed(32'sd262144)) ? 32'sd262144 : st1_scale_q16);
  wire signed [63:0] __mrp_3 = $signed($signed(st1_pos_pen <<< (32'sd16 & 32'd31))) * $signed(__clp_2);
  wire signed [47:0] __mrq_3 = __mrp_3[63:16];
  wire [15:0] __mrr_3 = __mrp_3[15:0];
  wire signed [48:0] __mri_3 = __mrq_3 + ((__mrr_3 > 16'd32768 || (__mrr_3 == 16'd32768 && __mrq_3[0])) ? 49'sd1 : 49'sd0);
  wire signed [31:0] __mro_3 = (__mri_3 > 49'sd2147483647) ? 32'sd2147483647 : ((__mri_3 < -49'sd2147483648) ? -32'sd2147483648 : __mri_3[31:0]);
  wire signed [31:0] __w_scaled_q16 = __mro_3;
  wire signed [31:0] __clp_4 = ($signed($signed($signed(__w_scaled_q16) >>> (32'sd16 & 32'd31))) < $signed(32'sd0)) ? 32'sd0 : (($signed($signed($signed(__w_scaled_q16) >>> (32'sd16 & 32'd31))) > $signed(32'sd1000)) ? 32'sd1000 : $signed($signed(__w_scaled_q16) >>> (32'sd16 & 32'd31)));
  wire signed [31:0] __w_total_deduct = __clp_4;
  wire signed [31:0] __w_base_score = $signed(32'sd1000 - __w_total_deduct);
  wire signed [31:0] __sel_5 = (($signed(st2_hard_fails) > $signed(32'sd0) ? 32'sd1 : 32'sd0) != 32'sd0) ? 32'sd0 : st2_base_score;
  wire signed [31:0] __ret_w_0 = __sel_5;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      vld_sr <= 3'b0;
      st1_hard_fails <= 32'sd0;
      st2_hard_fails <= 32'sd0;
      st1_deduct_i8x4 <= 32'sd0;
      st2_deduct_i8x4 <= 32'sd0;
      st1_weights_i8x4 <= 32'sd0;
      st2_weights_i8x4 <= 32'sd0;
      st1_scale_q16 <= 32'sd0;
      st2_scale_q16 <= 32'sd0;
      st1_weighted_raw <= 32'sd0;
      st2_weighted_raw <= 32'sd0;
      st1_pos_pen <= 32'sd0;
      st2_pos_pen <= 32'sd0;
      st2_scaled_q16 <= 32'sd0;
      st2_total_deduct <= 32'sd0;
      st2_base_score <= 32'sd0;
      out_o <= 32'sd0;
    end else if (pipe_en) begin
      vld_sr <= {vld_sr[1:0], s_axis_tvalid};
      st1_hard_fails <= hard_fails;
      st2_hard_fails <= st1_hard_fails;
      st1_deduct_i8x4 <= deduct_i8x4;
      st2_deduct_i8x4 <= st1_deduct_i8x4;
      st1_weights_i8x4 <= weights_i8x4;
      st2_weights_i8x4 <= st1_weights_i8x4;
      st1_scale_q16 <= scale_q16;
      st2_scale_q16 <= st1_scale_q16;
      st1_weighted_raw <= __w_weighted_raw;
      st2_weighted_raw <= st1_weighted_raw;
      st1_pos_pen <= __w_pos_pen;
      st2_pos_pen <= st1_pos_pen;
      st2_scaled_q16 <= __w_scaled_q16;
      st2_total_deduct <= __w_total_deduct;
      st2_base_score <= __w_base_score;
      out_o <= __ret_w_0;
    end
  end
endmodule
