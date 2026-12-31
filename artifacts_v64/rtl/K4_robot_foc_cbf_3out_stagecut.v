// HILLS v6.2.0 — Synthesizable 24-Cycle Restoring Q16.16 Square-Root Engine (~95 LUT4, 0 DSP, >130 MHz on ECP5)
module hills_qsqrt16_seq (
  input  wire               clk,
  input  wire               rst_n,
  input  wire               start_i,
  input  wire signed [31:0] x_i,
  output reg                done_o,
  output reg  signed [31:0] y_o
);
  reg        running;
  reg [4:0]  step_k;
  reg [31:0] ux_r, rem_r, root_r;
  wire [5:0] sh_amt = (step_k >= 5'd8) ? ({1'b0, step_k - 5'd8} << 1) : 6'd0;
  wire [1:0] b2 = (step_k >= 5'd8) ? ((ux_r >> sh_amt) & 2'd3) : 2'd0;
  wire [31:0] rem_sh = (rem_r << 2) | {30'd0, b2};
  wire [31:0] cand   = (root_r << 2) | 32'd1;
  wire        ge     = (rem_sh >= cand);
  wire [31:0] rem_nx = ge ? (rem_sh - cand) : rem_sh;
  wire [31:0] rt_nx  = ge ? ((root_r << 1) | 32'd1) : (root_r << 1);

  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      running <= 1'b0; step_k <= 5'd0; ux_r <= 32'd0; rem_r <= 32'd0; root_r <= 32'd0;
      done_o <= 1'b0; y_o <= 32'sd0;
    end else begin
      done_o <= 1'b0;
      if (start_i && !running) begin
        if (x_i <= 32'sd0) begin
          y_o <= 32'sd0; done_o <= 1'b1;
        end else begin
          ux_r <= x_i[31:0]; rem_r <= 32'd0; root_r <= 32'd0;
          step_k <= 5'd23; running <= 1'b1;
        end
      end else if (running) begin
        if (step_k == 5'd0) begin
          running <= 1'b0; done_o <= 1'b1; y_o <= $signed(rt_nx);
        end else begin
          rem_r <= rem_nx; root_r <= rt_nx; step_k <= step_k - 5'd1;
        end
      end
    end
  end
endmodule

// HILLS v6.2.0 — Synthesizable 48-Cycle Radix-2 Restoring Q16.16 Divider (~145 LUT4, 0 Comb Array, >110 MHz on ECP5)
module hills_qdiv16_radix2_seq (
  input  wire               clk,
  input  wire               rst_n,
  input  wire               start_i,
  input  wire signed [31:0] a_i,
  input  wire signed [31:0] b_i,
  output reg                done_o,
  output reg  signed [31:0] q_o
);
  reg        running, neg_r;
  reg [5:0]  step_k;
  reg [31:0] ua_r, ub_r, rem_r, q_lo_r;
  reg [15:0] q_hi_r;

  wire        in_bit  = (step_k >= 6'd16) ? ((ua_r >> (step_k - 6'd16)) & 1'b1) : 1'b0;
  wire [32:0] rem_sh  = {rem_r, in_bit};
  wire        ge      = (rem_sh >= {1'b0, ub_r});
  wire [31:0] rem_nx  = ge ? (rem_sh[31:0] - ub_r) : rem_sh[31:0];
  wire [15:0] qhi_nx  = (step_k >= 6'd32) ? {q_hi_r[14:0], ge} : q_hi_r;
  wire [31:0] qlo_nx  = (step_k <  6'd32) ? {q_lo_r[30:0], ge} : q_lo_r;

  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      running <= 1'b0; neg_r <= 1'b0; step_k <= 6'd0;
      ua_r <= 32'd0; ub_r <= 32'd0; rem_r <= 32'd0; q_lo_r <= 32'd0; q_hi_r <= 16'd0;
      done_o <= 1'b0; q_o <= 32'sd0;
    end else begin
      done_o <= 1'b0;
      if (start_i && !running) begin
        if (b_i == 32'sd0) begin
          q_o <= (a_i > 32'sd0) ? 32'sd2147483647 : ((a_i < 32'sd0) ? -32'sd2147483648 : 32'sd0);
          done_o <= 1'b1;
        end else begin
          neg_r <= (a_i < 32'sd0) ^ (b_i < 32'sd0);
          ua_r  <= (a_i < 32'sd0) ? (32'd0 - a_i[31:0]) : a_i[31:0];
          ub_r  <= (b_i < 32'sd0) ? (32'd0 - b_i[31:0]) : b_i[31:0];
          rem_r <= 32'd0; q_lo_r <= 32'd0; q_hi_r <= 16'd0;
          step_k <= 6'd47; running <= 1'b1;
        end
      end else if (running) begin
        if (step_k == 6'd0) begin
          running <= 1'b0; done_o <= 1'b1;
          if (!neg_r) begin
            q_o <= (qhi_nx != 16'd0 || qlo_nx > 32'h7fffffff) ? 32'sd2147483647 : $signed(qlo_nx);
          end else begin
            q_o <= (qhi_nx != 16'd0 || qlo_nx >= 32'h80000000) ? -32'sd2147483648 : -$signed(qlo_nx);
          end
        end else begin
          rem_r <= rem_nx; q_hi_r <= qhi_nx; q_lo_r <= qlo_nx; step_k <= step_k - 6'd1;
        end
      end
    end
  end
endmodule

// HILLS v6.2.0 — True Stage-Registered Multi-Cycle Radix-2 FSMD PE (0 Combinational Divider Arrays)
module robot_foc_cbf_3out_stagecut_pe (
  input  wire               clk,
  input  wire               rst_n,
  input  wire               s_axis_tvalid,
  output wire               s_axis_tready,
  input  wire signed [31:0] feat_d,
  input  wire signed [31:0] feat_q,
  input  wire signed [31:0] w_i8x4,
  input  wire signed [31:0] speed_q16,
  input  wire signed [31:0] dist_q16,
  output wire               m_axis_tvalid,
  input  wire               m_axis_tready,
  output reg  signed [31:0] out0_o,
  output reg  signed [31:0] out1_o,
  output reg  signed [31:0] out2_o
);
  reg [5:0] state;
  reg       out_vld;
  assign s_axis_tready = (state == 6'd0);
  assign m_axis_tvalid = out_vld;
  reg signed [31:0] r_feat_d;
  reg signed [31:0] r_feat_q;
  reg signed [31:0] r_w_i8x4;
  reg signed [31:0] r_speed_q16;
  reg signed [31:0] r_dist_q16;
  reg signed [31:0] r___mul_0;
  reg signed [31:0] r_ud_cmd;
  reg signed [31:0] r___mul_1;
  reg signed [31:0] r_uq_cmd;
  reg signed [31:0] r_v_pos;
  reg signed [31:0] r___mul_2;
  reg signed [31:0] r_d_stop;
  reg signed [31:0] r___mul_3;
  reg signed [31:0] r___mul_4;
  reg signed [31:0] r_mag_sq;
  reg signed [31:0] r___sq_5;
  reg signed [31:0] r_mag_i;
  reg signed [31:0] r___dnum_6;
  reg signed [31:0] r___dden_7;
  reg signed [31:0] r___dq_8;
  reg signed [31:0] r_scale_q16;
  reg signed [31:0] r___mul_9;
  reg signed [31:0] r_ud_proj;
  reg signed [31:0] r___mul_10;
  reg signed [31:0] r_uq_proj;
  reg signed [31:0] r_brk;
  reg sq_start; reg signed [31:0] sq_x; wire sq_done; wire signed [31:0] sq_y;
  hills_qsqrt16_seq u_qsqrt (.clk(clk), .rst_n(rst_n), .start_i(sq_start), .x_i(sq_x), .done_o(sq_done), .y_o(sq_y));
  reg dv_start; reg signed [31:0] dv_a, dv_b; wire dv_done; wire signed [31:0] dv_q;
  hills_qdiv16_radix2_seq u_qdiv (.clk(clk), .rst_n(rst_n), .start_i(dv_start), .a_i(dv_a), .b_i(dv_b), .done_o(dv_done), .q_o(dv_q));
  wire [31:0] __d4a_0 = r_feat_d, __d4b_0 = r_w_i8x4;
  wire signed [17:0] __d4s_0 = $signed(__d4a_0[7:0])*$signed(__d4b_0[7:0]) + $signed(__d4a_0[15:8])*$signed(__d4b_0[15:8]) + $signed(__d4a_0[23:16])*$signed(__d4b_0[23:16]) + $signed(__d4a_0[31:24])*$signed(__d4b_0[31:24]);
  wire signed [32:0] __d4t_0 = $signed(32'sd0) + $signed(__d4s_0);
  wire signed [31:0] __d4o_0 = (__d4t_0 > 33'sd2147483647) ? 32'sd2147483647 : ((__d4t_0 < -33'sd2147483648) ? -32'sd2147483648 : __d4t_0[31:0]);
  wire signed [31:0] __fw___mul_0 = __d4o_0;
  wire signed [31:0] __clp_1 = ($signed($signed(r___mul_0 <<< (32'sd6 & 32'd31))) < $signed(-32'sd327680)) ? -32'sd327680 : (($signed($signed(r___mul_0 <<< (32'sd6 & 32'd31))) > $signed(32'sd327680)) ? 32'sd327680 : $signed(r___mul_0 <<< (32'sd6 & 32'd31)));
  wire signed [31:0] __fw_ud_cmd = __clp_1;
  wire [31:0] __d4a_2 = r_feat_q, __d4b_2 = r_w_i8x4;
  wire signed [17:0] __d4s_2 = $signed(__d4a_2[7:0])*$signed(__d4b_2[7:0]) + $signed(__d4a_2[15:8])*$signed(__d4b_2[15:8]) + $signed(__d4a_2[23:16])*$signed(__d4b_2[23:16]) + $signed(__d4a_2[31:24])*$signed(__d4b_2[31:24]);
  wire signed [32:0] __d4t_2 = $signed(32'sd0) + $signed(__d4s_2);
  wire signed [31:0] __d4o_2 = (__d4t_2 > 33'sd2147483647) ? 32'sd2147483647 : ((__d4t_2 < -33'sd2147483648) ? -32'sd2147483648 : __d4t_2[31:0]);
  wire signed [31:0] __fw___mul_1 = __d4o_2;
  wire signed [31:0] __clp_3 = ($signed($signed(r___mul_1 <<< (32'sd6 & 32'd31))) < $signed(-32'sd327680)) ? -32'sd327680 : (($signed($signed(r___mul_1 <<< (32'sd6 & 32'd31))) > $signed(32'sd327680)) ? 32'sd327680 : $signed(r___mul_1 <<< (32'sd6 & 32'd31)));
  wire signed [31:0] __fw_uq_cmd = __clp_3;
  wire signed [31:0] __clp_4 = ($signed(r_speed_q16) < $signed(32'sd0)) ? 32'sd0 : (($signed(r_speed_q16) > $signed(32'sd2621440)) ? 32'sd2621440 : r_speed_q16);
  wire signed [31:0] __fw_v_pos = __clp_4;
  wire signed [63:0] __mrp_5 = $signed(r_v_pos) * $signed(r_v_pos);
  wire signed [47:0] __mrq_5 = __mrp_5[63:16];
  wire [15:0] __mrr_5 = __mrp_5[15:0];
  wire signed [48:0] __mri_5 = __mrq_5 + ((__mrr_5 > 16'd32768 || (__mrr_5 == 16'd32768 && __mrq_5[0])) ? 49'sd1 : 49'sd0);
  wire signed [31:0] __mro_5 = (__mri_5 > 49'sd2147483647) ? 32'sd2147483647 : ((__mri_5 < -49'sd2147483648) ? -32'sd2147483648 : __mri_5[31:0]);
  wire signed [31:0] __fw___mul_2 = __mro_5;
  wire signed [32:0] __sa_6 = $signed($signed($signed(r___mul_2) >>> (32'sd1 & 32'd31))) + $signed($signed($signed(r_v_pos) >>> (32'sd1 & 32'd31)));
  wire signed [31:0] __sad_6 = (__sa_6 > 33'sd2147483647) ? 32'sd2147483647 : ((__sa_6 < -33'sd2147483648) ? -32'sd2147483648 : __sa_6[31:0]);
  wire signed [31:0] __fw_d_stop = __sad_6;
  wire signed [63:0] __mrp_7 = $signed(r_ud_cmd) * $signed(r_ud_cmd);
  wire signed [47:0] __mrq_7 = __mrp_7[63:16];
  wire [15:0] __mrr_7 = __mrp_7[15:0];
  wire signed [48:0] __mri_7 = __mrq_7 + ((__mrr_7 > 16'd32768 || (__mrr_7 == 16'd32768 && __mrq_7[0])) ? 49'sd1 : 49'sd0);
  wire signed [31:0] __mro_7 = (__mri_7 > 49'sd2147483647) ? 32'sd2147483647 : ((__mri_7 < -49'sd2147483648) ? -32'sd2147483648 : __mri_7[31:0]);
  wire signed [31:0] __fw___mul_3 = __mro_7;
  wire signed [63:0] __mrp_8 = $signed(r_uq_cmd) * $signed(r_uq_cmd);
  wire signed [47:0] __mrq_8 = __mrp_8[63:16];
  wire [15:0] __mrr_8 = __mrp_8[15:0];
  wire signed [48:0] __mri_8 = __mrq_8 + ((__mrr_8 > 16'd32768 || (__mrr_8 == 16'd32768 && __mrq_8[0])) ? 49'sd1 : 49'sd0);
  wire signed [31:0] __mro_8 = (__mri_8 > 49'sd2147483647) ? 32'sd2147483647 : ((__mri_8 < -49'sd2147483648) ? -32'sd2147483648 : __mri_8[31:0]);
  wire signed [31:0] __fw___mul_4 = __mro_8;
  wire signed [32:0] __sa_9 = $signed(r___mul_3) + $signed(r___mul_4);
  wire signed [31:0] __sad_9 = (__sa_9 > 33'sd2147483647) ? 32'sd2147483647 : ((__sa_9 < -33'sd2147483648) ? -32'sd2147483648 : __sa_9[31:0]);
  wire signed [31:0] __fw_mag_sq = __sad_9;
  wire signed [31:0] __sqin___sq_5 = r_mag_sq;
  wire signed [31:0] __fw_mag_i = r___sq_5;
  wire signed [31:0] __fw___dnum_6 = 32'sd327680;
  wire signed [31:0] __clp_10 = ($signed(r_mag_i) < $signed(32'sd65536)) ? 32'sd65536 : (($signed(r_mag_i) > $signed(32'sd2147483647)) ? 32'sd2147483647 : r_mag_i);
  wire signed [31:0] __fw___dden_7 = __clp_10;
  wire signed [31:0] __sel_11 = (($signed(r_mag_i) > $signed(32'sd327680) ? 32'sd1 : 32'sd0) != 32'sd0) ? r___dq_8 : 32'sd65536;
  wire signed [31:0] __fw_scale_q16 = __sel_11;
  wire signed [63:0] __mrp_12 = $signed(r_ud_cmd) * $signed(r_scale_q16);
  wire signed [47:0] __mrq_12 = __mrp_12[63:16];
  wire [15:0] __mrr_12 = __mrp_12[15:0];
  wire signed [48:0] __mri_12 = __mrq_12 + ((__mrr_12 > 16'd32768 || (__mrr_12 == 16'd32768 && __mrq_12[0])) ? 49'sd1 : 49'sd0);
  wire signed [31:0] __mro_12 = (__mri_12 > 49'sd2147483647) ? 32'sd2147483647 : ((__mri_12 < -49'sd2147483648) ? -32'sd2147483648 : __mri_12[31:0]);
  wire signed [31:0] __fw___mul_9 = __mro_12;
  wire signed [31:0] __fw_ud_proj = r___mul_9;
  wire signed [63:0] __mrp_13 = $signed(r_uq_cmd) * $signed(r_scale_q16);
  wire signed [47:0] __mrq_13 = __mrp_13[63:16];
  wire [15:0] __mrr_13 = __mrp_13[15:0];
  wire signed [48:0] __mri_13 = __mrq_13 + ((__mrr_13 > 16'd32768 || (__mrr_13 == 16'd32768 && __mrq_13[0])) ? 49'sd1 : 49'sd0);
  wire signed [31:0] __mro_13 = (__mri_13 > 49'sd2147483647) ? 32'sd2147483647 : ((__mri_13 < -49'sd2147483648) ? -32'sd2147483648 : __mri_13[31:0]);
  wire signed [31:0] __fw___mul_10 = __mro_13;
  wire signed [31:0] __fw_uq_proj = r___mul_10;
  wire signed [31:0] __fw_brk = ($signed(r_dist_q16) <= $signed(r_d_stop) ? 32'sd1 : 32'sd0);
  wire signed [31:0] __sel_14 = (r_brk != 32'sd0) ? 32'sd0 : r_ud_proj;
  wire signed [31:0] __ret_f_0 = __sel_14;
  wire signed [31:0] __sel_15 = (r_brk != 32'sd0) ? -32'sd327680 : r_uq_proj;
  wire signed [31:0] __ret_f_1 = __sel_15;
  wire signed [31:0] __ret_f_2 = r_brk;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      state <= 6'd0; out_vld <= 1'b0;
      sq_start <= 1'b0; sq_x <= 32'sd0;
      dv_start <= 1'b0; dv_a <= 32'sd0; dv_b <= 32'sd0;
      out0_o <= 32'sd0;
      out1_o <= 32'sd0;
      out2_o <= 32'sd0;
      r_feat_d <= 32'sd0;
      r_feat_q <= 32'sd0;
      r_w_i8x4 <= 32'sd0;
      r_speed_q16 <= 32'sd0;
      r_dist_q16 <= 32'sd0;
      r___mul_0 <= 32'sd0;
      r_ud_cmd <= 32'sd0;
      r___mul_1 <= 32'sd0;
      r_uq_cmd <= 32'sd0;
      r_v_pos <= 32'sd0;
      r___mul_2 <= 32'sd0;
      r_d_stop <= 32'sd0;
      r___mul_3 <= 32'sd0;
      r___mul_4 <= 32'sd0;
      r_mag_sq <= 32'sd0;
      r___sq_5 <= 32'sd0;
      r_mag_i <= 32'sd0;
      r___dnum_6 <= 32'sd0;
      r___dden_7 <= 32'sd0;
      r___dq_8 <= 32'sd0;
      r_scale_q16 <= 32'sd0;
      r___mul_9 <= 32'sd0;
      r_ud_proj <= 32'sd0;
      r___mul_10 <= 32'sd0;
      r_uq_proj <= 32'sd0;
      r_brk <= 32'sd0;
    end else begin
      sq_start <= 1'b0;
      dv_start <= 1'b0;
      case (state)
        6'd0: begin
          if (s_axis_tvalid) begin
            r_feat_d <= feat_d;
            r_feat_q <= feat_q;
            r_w_i8x4 <= w_i8x4;
            r_speed_q16 <= speed_q16;
            r_dist_q16 <= dist_q16;
            state <= 6'd1;
          end
        end
        6'd1: begin r___mul_0 <= __fw___mul_0; state <= 6'd2; end
        6'd2: begin r_ud_cmd <= __fw_ud_cmd; state <= 6'd3; end
        6'd3: begin r___mul_1 <= __fw___mul_1; state <= 6'd4; end
        6'd4: begin r_uq_cmd <= __fw_uq_cmd; state <= 6'd5; end
        6'd5: begin r_v_pos <= __fw_v_pos; state <= 6'd6; end
        6'd6: begin r___mul_2 <= __fw___mul_2; state <= 6'd7; end
        6'd7: begin r_d_stop <= __fw_d_stop; state <= 6'd8; end
        6'd8: begin r___mul_3 <= __fw___mul_3; state <= 6'd9; end
        6'd9: begin r___mul_4 <= __fw___mul_4; state <= 6'd10; end
        6'd10: begin r_mag_sq <= __fw_mag_sq; state <= 6'd11; end
        6'd11: begin sq_x <= __sqin___sq_5; sq_start <= 1'b1; state <= 6'd12; end
        6'd12: begin if (sq_done) begin r___sq_5 <= sq_y; state <= 6'd13; end end
        6'd13: begin r_mag_i <= __fw_mag_i; state <= 6'd14; end
        6'd14: begin r___dnum_6 <= __fw___dnum_6; state <= 6'd15; end
        6'd15: begin r___dden_7 <= __fw___dden_7; state <= 6'd16; end
        6'd16: begin dv_a <= r___dnum_6; dv_b <= r___dden_7; dv_start <= 1'b1; state <= 6'd17; end
        6'd17: begin if (dv_done) begin r___dq_8 <= dv_q; state <= 6'd18; end end
        6'd18: begin r_scale_q16 <= __fw_scale_q16; state <= 6'd19; end
        6'd19: begin r___mul_9 <= __fw___mul_9; state <= 6'd20; end
        6'd20: begin r_ud_proj <= __fw_ud_proj; state <= 6'd21; end
        6'd21: begin r___mul_10 <= __fw___mul_10; state <= 6'd22; end
        6'd22: begin r_uq_proj <= __fw_uq_proj; state <= 6'd23; end
        6'd23: begin r_brk <= __fw_brk; state <= 6'd24; end
        6'd24: begin
          out0_o <= __ret_f_0;
          out1_o <= __ret_f_1;
          out2_o <= __ret_f_2;
          out_vld <= 1'b1; state <= 6'd25;
        end
        6'd25: begin
          if (m_axis_tready) begin out_vld <= 1'b0; state <= 6'd0; end
        end
        default: state <= 6'd0;
      endcase
    end
  end
endmodule
